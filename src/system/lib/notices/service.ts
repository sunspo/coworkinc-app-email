import { desc, eq, sql } from "drizzle-orm";
import { getDb, type AppDatabase } from "@mailflare/plugin-sdk/host/db";
import { driveSharedDrives, noticeBatches, noticeDeliveries } from "@mailflare/plugin-sdk/host/db/schema";
import { newId } from "@mailflare/plugin-sdk/host/lib/ids";
import { sendEmail } from "@mailflare/plugin-sdk/host/lib/email/send";
import { getService } from "@mailflare/plugin-sdk/host/lib/apps/registers";
import { listAccessibleMailboxes } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { createAuditLog } from "@mailflare/plugin-sdk/host/lib/mailboxes/audit";
import { isMissingTableError } from "@mailflare/plugin-sdk/host/lib/database-errors";
import { getMailboxDomainAddresses } from "@mailflare/plugin-sdk/host/lib/mailboxes/domain-addresses";
import type { SessionUser } from "@mailflare/plugin-sdk/host/lib/auth/types";
import { fromUnixSeconds, parseNoticeKind, parsePersonIds, parseStoredPersonIds, unixSeconds, type NoticeKind } from "./access";

type MembershipRecipient = { personId: string; name: string; channel: "email" | "mail"; destination: string };
type MembershipService = { listNoticeRecipients(env: unknown, options?: { includeOptOut?: boolean; secondaryCopies?: boolean }): Promise<MembershipRecipient[]> };
type RecordsService = {
	fileDocument(env: unknown, input: { ownerUserId: string; parentId: string | null; name: string; html: string; sharedDriveId?: string | null; folderClass?: "inspectable" | "board" | "withheld" }): Promise<{ id: string }>;
	lockItem?(env: unknown, itemId: string, actorUserId: string): Promise<void>;
};

async function secretaryMailbox(env: CloudflareEnv, user: Pick<SessionUser, "id" | "email" | "role">) {
	const boxes = await listAccessibleMailboxes(getDb(env), user);
	const shared = boxes.find((box) => box.type === "shared" && (box.permission === "send_as" || box.permission === "send_on_behalf" || box.permission === "full_access"));
	return shared ?? boxes.find((box) => box.permission === "full_access" || box.permission === "send_as") ?? null;
}

export const noticesService = {
	async sendNotice(env: CloudflareEnv, user: Pick<SessionUser, "id" | "email" | "role">, input: { kind: "individual" | "general"; subject: string; bodyHtml: string; mailboxId?: string; secondaryCopies?: boolean; personIds?: string[] }) {
		const db = getDb(env);
		const membership = await getService<MembershipService>(env, "membership.v1");
		if (!membership) throw new Error("Membership is not available");
		const mailbox = input.mailboxId
			? (await listAccessibleMailboxes(db, user)).find((box) => box.id === input.mailboxId) ?? null
			: await secretaryMailbox(env, user);
		if (!mailbox) throw new Error("Choose a mailbox that can send association notices");
		const addresses = await getMailboxDomainAddresses(db, mailbox);
		const from = addresses[0] ?? `${mailbox.localPart}@${mailbox.hostname}`;
		let recipients = await membership.listNoticeRecipients(env, { includeOptOut: true, secondaryCopies: input.secondaryCopies });
		if (input.kind === "individual") {
			if (!input.personIds?.length) throw new Error("Choose a member for an individual notice");
			recipients = recipients.filter((row) => input.personIds!.includes(row.personId));
		}
		const html = /<[a-z][\s\S]*>/i.test(input.bodyHtml) ? input.bodyHtml : `<p>${input.bodyHtml.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</p>`;
		const batchId = newId("ntc");
		await db.insert(noticeBatches).values({ id: batchId, kind: input.kind, subject: input.subject, bodyHtml: input.bodyHtml, mailboxId: mailbox.id, createdByUserId: user.id, createdAt: new Date() });
		for (const recipient of recipients) {
			if (recipient.channel === "email") {
				try {
					await sendEmail(env, { userId: user.id, mailboxId: mailbox.id, from, to: recipient.destination, subject: input.subject, html });
					await db.insert(noticeDeliveries).values({ id: newId("ntd"), batchId, personId: recipient.personId, channel: "email", destination: recipient.destination, status: "sent", createdAt: new Date() });
				} catch {
					await db.insert(noticeDeliveries).values({ id: newId("ntd"), batchId, personId: recipient.personId, channel: "email", destination: recipient.destination, status: "bounced", createdAt: new Date() });
					const fallback = recipients.find((row) => row.personId === recipient.personId && row.channel === "mail");
					if (fallback) await db.insert(noticeDeliveries).values({ id: newId("ntd"), batchId, personId: recipient.personId, channel: "mail", destination: fallback.destination, status: "fallback", createdAt: new Date() });
				}
			} else {
				await db.insert(noticeDeliveries).values({ id: newId("ntd"), batchId, personId: recipient.personId, channel: "mail", destination: recipient.destination, status: "posted", createdAt: new Date() });
			}
		}
		if (input.kind === "general") {
			const records = await getService<RecordsService>(env, "records.v1");
			if (records) {
				let parentId: string | null = null;
				let sharedDriveId: string | null = null;
				try {
					const [drive] = await db.select().from(driveSharedDrives).limit(1);
					if (drive) {
						parentId = drive.rootItemId;
						sharedDriveId = drive.id;
					}
				} catch (error) {
					if (!isMissingTableError(error)) throw error;
				}
				const filed = await records.fileDocument(env, { ownerUserId: user.id, parentId, name: `Notice posting: ${input.subject}`, html, sharedDriveId, folderClass: "inspectable" });
				await records.lockItem?.(env, filed.id, user.id);
				await db.update(noticeBatches).set({ postingItemId: filed.id }).where(eq(noticeBatches.id, batchId));
				await db.insert(noticeDeliveries).values({ id: newId("ntd"), batchId, personId: null, channel: "posting", destination: filed.id, status: "posted", createdAt: new Date() });
			}
		}
		await createAuditLog(env, { actorUserId: user.id, mailboxId: mailbox.id, action: "notice.send", metadata: { batchId, kind: input.kind, subject: input.subject } });
		return { batchId };
	},
	async listBatches(env: CloudflareEnv) {
		try {
			return await getDb(env).select().from(noticeBatches).orderBy(desc(noticeBatches.createdAt)).limit(100);
		} catch (error) {
			if (isMissingTableError(error)) return [];
			throw error;
		}
	},
	async listDeliveries(env: CloudflareEnv, batchId: string) {
		try {
			return await getDb(env).select().from(noticeDeliveries).where(eq(noticeDeliveries.batchId, batchId));
		} catch (error) {
			if (isMissingTableError(error)) return [];
			throw error;
		}
	},
	async getBatch(env: CloudflareEnv, batchId: string) {
		try {
			const [batch] = await getDb(env).select().from(noticeBatches).where(eq(noticeBatches.id, batchId)).limit(1);
			return batch ?? null;
		} catch (error) {
			if (isMissingTableError(error)) return null;
			throw error;
		}
	},
	async listDrafts(env: CloudflareEnv) {
		try {
			const rows = await noticeDb(env).all<NoticeDraftRow>(sql`SELECT id, kind, subject, body_html, mailbox_id, created_by_user_id, secondary_copies, person_ids, created_at, updated_at FROM notice_drafts ORDER BY updated_at DESC LIMIT 100`);
			return rows.map(serializeDraft);
		} catch (error) {
			if (isMissingTableError(error)) return [];
			throw error;
		}
	},
	async getDraft(env: CloudflareEnv, draftId: string) {
		try {
			const [row] = await noticeDb(env).all<NoticeDraftRow>(sql`SELECT id, kind, subject, body_html, mailbox_id, created_by_user_id, secondary_copies, person_ids, created_at, updated_at FROM notice_drafts WHERE id = ${draftId} LIMIT 1`);
			return row ? serializeDraft(row) : null;
		} catch (error) {
			if (isMissingTableError(error)) return null;
			throw error;
		}
	},
	async saveDraft(env: CloudflareEnv, user: Pick<SessionUser, "id">, input: { kind: NoticeKind; subject: string; bodyHtml: string; mailboxId?: string; secondaryCopies?: boolean; personIds?: string[] }) {
		const id = newId("ndf");
		const now = unixSeconds();
		await noticeDb(env).run(sql`INSERT INTO notice_drafts (id, kind, subject, body_html, mailbox_id, created_by_user_id, secondary_copies, person_ids, created_at, updated_at) VALUES (${id}, ${input.kind}, ${input.subject}, ${input.bodyHtml}, ${input.mailboxId ?? null}, ${user.id}, ${input.secondaryCopies ? 1 : 0}, ${JSON.stringify(parsePersonIds(input.personIds))}, ${now}, ${now})`);
		return { draftId: id };
	},
	async updateDraft(env: CloudflareEnv, draftId: string, input: { kind: NoticeKind; subject: string; bodyHtml: string; mailboxId?: string; secondaryCopies?: boolean; personIds?: string[] }) {
		const existing = await this.getDraft(env, draftId);
		if (!existing) return null;
		await noticeDb(env).run(sql`UPDATE notice_drafts SET kind = ${input.kind}, subject = ${input.subject}, body_html = ${input.bodyHtml}, mailbox_id = ${input.mailboxId ?? null}, secondary_copies = ${input.secondaryCopies ? 1 : 0}, person_ids = ${JSON.stringify(parsePersonIds(input.personIds))}, updated_at = ${unixSeconds()} WHERE id = ${draftId}`);
		return this.getDraft(env, draftId);
	},
	async deleteDraft(env: CloudflareEnv, draftId: string) {
		const existing = await this.getDraft(env, draftId);
		if (!existing) return false;
		await noticeDb(env).run(sql`DELETE FROM notice_drafts WHERE id = ${draftId}`);
		return true;
	},
	async sendDraft(env: CloudflareEnv, user: Pick<SessionUser, "id" | "email" | "role">, draftId: string) {
		const draft = await this.getDraft(env, draftId);
		if (!draft) throw new Error("Draft not found");
		const kind = parseNoticeKind(draft.kind);
		if (!kind) throw new Error("Enter a notice type, subject, and body");
		const result = await this.sendNotice(env, user, { kind, subject: draft.subject, bodyHtml: draft.bodyHtml, mailboxId: draft.mailboxId ?? undefined, secondaryCopies: draft.secondaryCopies, personIds: draft.personIds });
		await this.deleteDraft(env, draftId);
		return result;
	},
	async getNotice(env: CloudflareEnv, id: string) {
		const batch = await this.getBatch(env, id);
		if (batch) {
			return {
				notice: {
					id: batch.id,
					status: "sent" as const,
					kind: batch.kind,
					subject: batch.subject,
					bodyHtml: batch.bodyHtml,
					mailboxId: batch.mailboxId,
					createdByUserId: batch.createdByUserId,
					postingItemId: batch.postingItemId,
					createdAt: batch.createdAt,
					secondaryCopies: false,
					personIds: [] as string[],
				},
				deliveries: await this.listDeliveries(env, id),
			};
		}
		const draft = await this.getDraft(env, id);
		if (!draft) return null;
		return { notice: { ...draft, status: "draft" as const, postingItemId: null }, deliveries: [] };
	},
};

type NoticeDraftRow = {
	id: string;
	kind: string;
	subject: string;
	body_html?: string;
	bodyHtml?: string;
	mailbox_id?: string | null;
	mailboxId?: string | null;
	created_by_user_id?: string | null;
	createdByUserId?: string | null;
	secondary_copies?: number | boolean | null;
	secondaryCopies?: number | boolean | null;
	person_ids?: string | null;
	personIds?: string | null;
	created_at?: number;
	createdAt?: number;
	updated_at?: number;
	updatedAt?: number;
};

function noticeDb(env: CloudflareEnv) {
	return getDb(env) as AppDatabase;
}

function serializeDraft(row: NoticeDraftRow) {
	return {
		id: row.id,
		kind: row.kind,
		subject: row.subject,
		bodyHtml: row.body_html ?? row.bodyHtml ?? "",
		mailboxId: row.mailbox_id ?? row.mailboxId ?? null,
		createdByUserId: row.created_by_user_id ?? row.createdByUserId ?? null,
		secondaryCopies: Boolean(row.secondary_copies ?? row.secondaryCopies),
		personIds: parseStoredPersonIds(row.person_ids ?? row.personIds),
		createdAt: fromUnixSeconds(row.created_at ?? row.createdAt),
		updatedAt: fromUnixSeconds(row.updated_at ?? row.updatedAt),
	};
}
