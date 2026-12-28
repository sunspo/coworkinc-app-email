import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const access = await import(pathToFileURL(join(root, "src/system/lib/notices/access.ts")).href);

test("admin, board, officer, and manager can manage notices", () => {
	assert.equal(access.canUseNotices({ role: "admin" }), true);
	assert.equal(access.canUseNotices({ role: "user", associationRole: "board" }), true);
	assert.equal(access.canUseNotices({ role: "user", associationRole: "officer" }), true);
	assert.equal(access.canUseNotices({ role: "user", associationRole: "manager" }), true);
});

test("member_inspect and ordinary members cannot manage notices", () => {
	assert.equal(access.canUseNotices({ role: "user", associationRole: "member_inspect" }), false);
	assert.equal(access.canUseNotices({ role: "user", associationRole: "none" }), false);
	assert.equal(access.canUseNotices({ role: "user" }), false);
});

test("a draft can be saved with a subject or body, and send stays a separate check", () => {
	assert.equal(access.canSaveDraft({ subject: "Budget", bodyHtml: "" }), true);
	assert.equal(access.canSaveDraft({ subject: "", bodyHtml: "Draft text" }), true);
	assert.equal(access.canSaveDraft({ subject: "  ", bodyHtml: "  " }), false);
	assert.equal(access.canSendNotice({ kind: "general", subject: "Budget", bodyHtml: "Text", personIds: [] }), true);
	assert.equal(access.canSendNotice({ kind: "individual", subject: "Hearing", bodyHtml: "Text", personIds: [] }), false);
	assert.equal(access.canSendNotice({ kind: "general", subject: "", bodyHtml: "Text", personIds: [] }), false);
});

test("sent notices stay records and drafts remain mutable", () => {
	assert.equal(access.canMutateNotice("draft"), true);
	assert.equal(access.canMutateNotice("sent"), false);
});
