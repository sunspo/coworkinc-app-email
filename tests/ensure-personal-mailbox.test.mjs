import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const directory = mkdtempSync(join(root, "node_modules", "ensure-personal-mailbox-test-"));
after(() => rmSync(directory, { recursive: true, force: true }));
await build({
	stdin: {
		contents: `
			export { SqliteDatabase } from "./server/runtime/sqlite-database.ts";
			export { applyMigrations } from "./server/runtime/migrate.ts";
			export { createSession } from "./src/lib/auth/session.ts";
			export * as mailboxes from "./packages/plugin-app-email/src/routes/mailboxes/route.ts";
		`,
		resolveDir: root,
		sourcefile: "ensure-personal-mailbox-test-entry.ts",
	},
	outfile: join(directory, "entry.mjs"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node24",
	tsconfig: join(root, "tsconfig.json"),
	packages: "external",
	alias: { "next/headers": "next/headers.js", "next/server": "next/server.js", "cloudflare:workers": "./server/runtime/cloudflare-workers.ts" },
	logLevel: "silent",
});
const { SqliteDatabase, applyMigrations, createSession, mailboxes } = await import(pathToFileURL(join(directory, "entry.mjs")).href);

async function fixture(t) {
	const database = new SqliteDatabase(":memory:");
	t.after(() => database.db.close());
	await applyMigrations(database, join(root, "drizzle/migrations"));
	const sql = database.db;
	sql.exec(`
		INSERT INTO users (id, email, password_hash, name, role, is_primary_admin, can_manage_users, can_manage_mailboxes, created_at)
			VALUES
			('admin', 'admin@one.test', 'hash', 'Admin', 'admin', 1, 1, 1, 1),
			('shared-only', 'board@one.test', 'hash', 'Board', 'user', 0, 0, 0, 1),
			('empty', 'empty@one.test', 'hash', 'Empty', 'user', 0, 0, 0, 1),
			('personal', 'person@one.test', 'hash', 'Person', 'user', 0, 0, 0, 1);
		INSERT INTO domains (id, user_id, hostname, zone_id, status, created_at)
			VALUES ('one', 'admin', 'one.test', 'zone-one', 'active', 1);
		INSERT INTO mailboxes (id, user_id, domain_id, local_part, display_name, type, use_all_domains, disabled, created_at)
			VALUES
			('m-admin', 'admin', 'one', 'admin', 'Admin', 'personal', 0, 0, 1),
			('m-shared', 'admin', 'one', 'office', 'Office', 'shared', 0, 0, 1),
			('m-person', 'personal', 'one', 'person', 'Person', 'personal', 0, 0, 1);
		INSERT INTO mailbox_access (id, mailbox_id, user_id, permission, created_at)
			VALUES ('acc-shared', 'm-shared', 'shared-only', 'full_access', 1);
		INSERT INTO license_settings (id, instance_id, plan, state, features, updated_at)
			VALUES ('default', 'ensure-personal-test', 'business', 'active', '[]', 1);
	`);
	const env = { DB: database, MAILFLARE_RUNTIME: "node", CF_TOKEN: "test-only" };
	globalThis.__mailflareNodeEnv = env;
	t.after(() => { delete globalThis.__mailflareNodeEnv; });
	t.mock.method(globalThis, "fetch", async (url, init = {}) => {
		const parsed = new URL(url);
		assert.equal(parsed.origin, "https://api.cloudflare.com", "tests must not contact real services");
		assert.match(parsed.pathname, /\/email\/routing\/rules/);
		const method = init.method ?? "GET";
		if (method === "GET") return Response.json({ success: true, result: [] });
		const body = init.body ? JSON.parse(init.body) : {};
		return Response.json({ success: true, result: { ...body, id: "rule-1" } });
	});
	const sessions = new Map();
	for (const id of ["shared-only", "empty", "personal"]) sessions.set(id, await createSession(env, id));
	const list = (actor) => mailboxes.GET(new Request("https://mail.test/api/mailboxes?view=selection", {
		headers: { Authorization: `Bearer ${sessions.get(actor)}` },
	}));
	return { sql, list };
}

test("an account with only a shared inbox keeps that inbox and does not get a personal one", async (t) => {
	const f = await fixture(t);
	const response = await f.list("shared-only");
	assert.equal(response.status, 200);
	const { mailboxes: rows } = await response.json();
	assert.deepEqual(rows.map((row) => row.localPart), ["office"]);
	assert.equal(f.sql.prepare("SELECT COUNT(*) AS n FROM mailboxes WHERE user_id='shared-only'").get().n, 0);
	assert.equal(f.sql.prepare("SELECT id FROM mailboxes WHERE local_part='board'").get(), undefined);
});

test("an account with no inbox still gets its login mailbox", async (t) => {
	const f = await fixture(t);
	const response = await f.list("empty");
	assert.equal(response.status, 200);
	const { mailboxes: rows } = await response.json();
	assert.deepEqual(rows.map((row) => row.localPart), ["empty"]);
	assert.equal(f.sql.prepare("SELECT type FROM mailboxes WHERE user_id='empty'").get().type, "personal");
});

test("an account that already owns a personal inbox is left unchanged", async (t) => {
	const f = await fixture(t);
	const response = await f.list("personal");
	assert.equal(response.status, 200);
	const { mailboxes: rows } = await response.json();
	assert.deepEqual(rows.map((row) => row.id), ["m-person"]);
	assert.equal(f.sql.prepare("SELECT COUNT(*) AS n FROM mailboxes WHERE user_id='personal'").get().n, 1);
});
