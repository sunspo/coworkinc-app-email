import { NextResponse } from "next/server";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { requireSessionUser } from "@mailflare/plugin-sdk/host/lib/api/auth";
import { hasValidSessionMutationOrigin } from "@mailflare/plugin-sdk/host/lib/auth/origin";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";
import { noticesService } from "../../system/lib/notices/service";

function canUseNotices(user: { role: string; associationRole?: string | null }) {
	return user.role === "admin" || user.associationRole === "board" || user.associationRole === "officer" || user.associationRole === "manager";
}

async function getHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!canUseNotices(auth.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	return NextResponse.json({ batches: await noticesService.listBatches(env) });
}

async function postHandler(request: Request) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!hasValidSessionMutationOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
	if (!canUseNotices(auth.user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	const body = await request.json().catch(() => ({})) as { kind?: "individual" | "general"; subject?: string; bodyHtml?: string; mailboxId?: string; secondaryCopies?: boolean; personIds?: string[] };
	if (!body.kind || !body.subject?.trim() || !body.bodyHtml?.trim()) return NextResponse.json({ error: "Enter a notice type, subject, and body" }, { status: 400 });
	try {
		const result = await noticesService.sendNotice(env, auth.user, { kind: body.kind, subject: body.subject.trim(), bodyHtml: body.bodyHtml, mailboxId: body.mailboxId, secondaryCopies: body.secondaryCopies, personIds: body.personIds });
		return NextResponse.json(result, { status: 201 });
	} catch (error) {
		return NextResponse.json({ error: error instanceof Error ? error.message : "Could not send the notice" }, { status: 400 });
	}
}

export const GET = appGate("app-email", getHandler);
export const POST = appGate("app-email", postHandler);
