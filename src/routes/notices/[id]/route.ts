import { NextResponse } from "next/server";
import { getEnv } from "@mailflare/plugin-sdk/host/lib/cloudflare";
import { requireSessionUser } from "@mailflare/plugin-sdk/host/lib/api/auth";
import { appGate } from "@mailflare/plugin-sdk/host/lib/apps/gate";
import { noticesService } from "../../../system/lib/notices/service";

async function getHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
	const env = getEnv();
	const auth = await requireSessionUser(env, request);
	if (auth.error) return auth.error;
	if (!(auth.user.role === "admin" || auth.user.associationRole === "board" || auth.user.associationRole === "officer" || auth.user.associationRole === "manager")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
	const { id } = await params;
	return NextResponse.json({ deliveries: await noticesService.listDeliveries(env, id) });
}

export const GET = appGate("app-email", getHandler);
