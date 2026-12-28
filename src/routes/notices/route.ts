import { NextResponse } from "next/server";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { requireSessionUser } from "@mailflare/plugin-sdk/host/lib/api/auth";
import { hasValidSessionMutationOrigin } from "@mailflare/plugin-sdk/host/lib/auth/origin";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";
import { noticesService } from "../../system/lib/notices/service";
import { canSaveDraft, canSendNotice, canUseNotices, noticeText, parseNoticeKind, parsePersonIds, type NoticeWriteInput } from "../../system/lib/notices/access";

async function getHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!canUseNotices(auth.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	const [batches, drafts] = await Promise.all([noticesService.listBatches(env), noticesService.listDrafts(env)]);
	return NextResponse.json({ batches, drafts });
}

async function postHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	if (!canUseNotices(auth.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	const body = await request.json().catch(() => ({})) as NoticeWriteInput & { action?: unknown; draft?: unknown; saveDraft?: unknown };
	const kind = parseNoticeKind(body.kind);
	const subject = noticeText(body.subject).trim();
	const bodyHtml = noticeText(body.bodyHtml);
	const personIds = parsePersonIds(body.personIds);
	const mailboxId = typeof body.mailboxId === "string" && body.mailboxId.trim() ? body.mailboxId.trim() : undefined;
	const secondaryCopies = body.secondaryCopies === true;
	const savingDraft = body.action === "draft" || body.draft === true || body.saveDraft === true;
	if (savingDraft) {
		if (!kind || !canSaveDraft({ subject, bodyHtml })) return NextResponse.json({ error: "Enter a notice type and a subject or body to save a draft" }, { status: 400 });
		try {
			const result = await noticesService.saveDraft(env, auth.user, { kind, subject, bodyHtml, mailboxId, secondaryCopies, personIds });
			return NextResponse.json(result, { status: 201 });
		} catch (error) {
			return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save the draft" }, { status: 400 });
		}
	}
	if (!canSendNotice({ kind, subject, bodyHtml, personIds })) return NextResponse.json({ error: kind === "individual" && personIds.length === 0 ? "Choose a member for an individual notice" : "Enter a notice type, subject, and body" }, { status: 400 });
	try {
		const result = await noticesService.sendNotice(env, auth.user, { kind: kind!, subject, bodyHtml, mailboxId, secondaryCopies, personIds: kind === "individual" ? personIds : undefined });
		return NextResponse.json(result, { status: 201 });
	} catch (error) {
		return NextResponse.json({ error: error instanceof Error ? error.message : "Could not send the notice" }, { status: 400 });
	}
}

export const GET = appGate("app-email", getHandler);
export const POST = appGate("app-email", postHandler);
