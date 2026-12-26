import { desc, eq } from "drizzle-orm";
import { getDb } from "@mailflare/plugin-sdk/host/db";
import { driveSharedDrives, noticeBatches, noticeDeliveries } from "@mailflare/plugin-sdk/host/db/schema";
import { newId } from "@mailflare/plugin-sdk/host/lib/ids";
import { sendEmail } from "@mailflare/plugin-sdk/host/lib/email/send";
import { getService } from "@mailflare/plugin-sdk/host/lib/apps/registers";
import { listAccessibleMailboxes } from "@mailflare/plugin-sdk/host/lib/mailboxes/access";
import { createAuditLog } from "@mailflare/plugin-sdk/host/lib/mailboxes/audit";
import { isMissingTableError } from "@mailflare/plugin-sdk/host/lib/database-errors";
import { getMailboxDomainAddresses } from "@mailflare/plugin-sdk/host/lib/mailboxes/domain-addresses";
import type { SessionUser } from "@mailflare/plugin-sdk/host/lib/auth/types";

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
};
