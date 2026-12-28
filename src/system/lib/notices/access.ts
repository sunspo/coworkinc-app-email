export function canUseNotices(user: { role: string; associationRole?: string | null }) {
	return user.role === "admin" || user.associationRole === "board" || user.associationRole === "officer" || user.associationRole === "manager";
}

export type NoticeKind = "individual" | "general";

export type NoticeWriteInput = {
	kind?: unknown;
	subject?: unknown;
	bodyHtml?: unknown;
	mailboxId?: unknown;
	secondaryCopies?: unknown;
	personIds?: unknown;
};

export function parseNoticeKind(value: unknown): NoticeKind | null {
	return value === "individual" || value === "general" ? value : null;
}

export function parsePersonIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
}

export function parseStoredPersonIds(value: unknown): string[] {
	if (typeof value !== "string" || !value.trim()) return [];
	try {
		return parsePersonIds(JSON.parse(value));
	} catch {
		return [];
	}
}

export function noticeText(value: unknown): string {
	return typeof value === "string" ? value : "";
}

export function canSaveDraft(input: { subject: string; bodyHtml: string }) {
	return Boolean(input.subject.trim() || input.bodyHtml.trim());
}

export function canSendNotice(input: { kind: NoticeKind | null; subject: string; bodyHtml: string; personIds: string[] }) {
	if (!input.kind || !input.subject.trim() || !input.bodyHtml.trim()) return false;
	if (input.kind === "individual" && input.personIds.length === 0) return false;
	return true;
}

/** Sent notices and their delivery logs stay as association records. */
export function canMutateNotice(status: "draft" | "sent") {
	return status === "draft";
}

export function unixSeconds(date = new Date()) {
	return Math.floor(date.getTime() / 1000);
}

export function fromUnixSeconds(value: unknown) {
	const seconds = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(seconds) || seconds <= 0) return new Date(0).toISOString();
	return new Date(seconds * 1000).toISOString();
}
