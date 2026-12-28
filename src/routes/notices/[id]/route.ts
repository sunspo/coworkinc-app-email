import { NextResponse } from "next/server";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { requireSessionUser } from "@mailflare/plugin-sdk/host/lib/api/auth";
import { hasValidSessionMutationOrigin } from "@mailflare/plugin-sdk/host/lib/auth/origin";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";
import { noticesService } from "../../../system/lib/notices/service";
import { canMutateNotice, canSaveDraft, canSendNotice, canUseNotices, noticeText, parseNoticeKind, parsePersonIds, type NoticeWriteInput } from "../../../system/lib/notices/access";

async function getHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!canUseNotices(auth.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	const { id } = await params;
	const result = await noticesService.getNotice(env, id);
	if (!result) return NextResponse.json({ error: "Notice not found" }, { status: 404 });
	return NextResponse.json(result);
}

async function patchHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	if (!canUseNotices(auth.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	const { id } = await params;
	const current = await noticesService.getNotice(env, id);
	if (!current) return NextResponse.json({ error: "Notice not found" }, { status: 404 });
	if (!canMutateNotice(current.notice.status)) return NextResponse.json({ error: "A sent notice is an association record and cannot be edited" }, { status: 409 });
	const body = await request.json().catch(() => ({})) as NoticeWriteInput;
	const kind = parseNoticeKind(body.kind) ?? parseNoticeKind(current.notice.kind);
	const subject = body.subject === undefined ? current.notice.subject : noticeText(body.subject).trim();
	const bodyHtml = body.bodyHtml === undefined ? current.notice.bodyHtml : noticeText(body.bodyHtml);
	const personIds = body.personIds === undefined ? current.notice.personIds : parsePersonIds(body.personIds);
	const mailboxId = body.mailboxId === undefined ? current.notice.mailboxId ?? undefined : (typeof body.mailboxId === "string" && body.mailboxId.trim() ? body.mailboxId.trim() : undefined);
	const secondaryCopies = body.secondaryCopies === undefined ? current.notice.secondaryCopies : body.secondaryCopies === true;
	if (!kind || !canSaveDraft({ subject, bodyHtml })) return NextResponse.json({ error: "Enter a notice type and a subject or body to save a draft" }, { status: 400 });
	try {
		const draft = await noticesService.updateDraft(env, id, { kind, subject, bodyHtml, mailboxId, secondaryCopies, personIds });
		if (!draft) return NextResponse.json({ error: "Notice not found" }, { status: 404 });
		return NextResponse.json({ draft });
	} catch (error) {
		return NextResponse.json({ error: error instanceof Error ? error.message : "Could not update the draft" }, { status: 400 });
	}
}

async function deleteHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	if (!canUseNotices(auth.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	const { id } = await params;
	const current = await noticesService.getNotice(env, id);
	if (!current) return NextResponse.json({ error: "Notice not found" }, { status: 404 });
	if (!canMutateNotice(current.notice.status)) return NextResponse.json({ error: "A sent notice is an association record and cannot be deleted" }, { status: 409 });
	await noticesService.deleteDraft(env, id);
	return NextResponse.json({ ok: true });
}

async function postHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	if (!canUseNotices(auth.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	const { id } = await params;
	const current = await noticesService.getNotice(env, id);
	if (!current) return NextResponse.json({ error: "Notice not found" }, { status: 404 });
	if (!canMutateNotice(current.notice.status)) return NextResponse.json({ error: "This notice has already been sent" }, { status: 409 });
	const kind = parseNoticeKind(current.notice.kind);
	if (!canSendNotice({ kind, subject: current.notice.subject, bodyHtml: current.notice.bodyHtml, personIds: current.notice.personIds })) {
		return NextResponse.json({ error: kind === "individual" && current.notice.personIds.length === 0 ? "Choose a member for an individual notice" : "Enter a notice type, subject, and body" }, { status: 400 });
	}
	try {
		const result = await noticesService.sendDraft(env, auth.user, id);
		return NextResponse.json(result, { status: 201 });
	} catch (error) {
		return NextResponse.json({ error: error instanceof Error ? error.message : "Could not send the notice" }, { status: 400 });
	}
}

export const GET = appGate("app-email", getHandler);
export const PATCH = appGate("app-email", patchHandler);
export const DELETE = appGate("app-email", deleteHandler);
export const POST = appGate("app-email", postHandler);
