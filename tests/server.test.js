import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { openDb, makeStore, matches } from "../server/db.js";
import { makeAuth } from "../server/auth.js";
import { createServer } from "../server/app.js";
import { runReminders } from "../server/reminders.js";

const db = openDb(":memory:");
const store = makeStore(db);
const auth = makeAuth(db);
let server, base;

before(async () => {
  server = createServer({ store, auth, distDir: null, appUrl: "http://x" });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

function client() {
  let cookie = "";
  return async (path, { method = "GET", body } = {}) => {
    const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = res.headers.get("set-cookie"); if (sc) cookie = sc.split(";")[0];
    const t = await res.text();
    return { status: res.status, data: t ? JSON.parse(t) : null };
  };
}

test("filters support operators", () => {
  const r = { a: 5, s: "Allocated", e: "" };
  assert.ok(matches(r, { a: { $gt: 3, $lte: 5 }, s: { $in: ["Allocated"] } }));
  assert.ok(!matches(r, { e: { $gt: "" } }));
  assert.ok(matches(r, { $or: [{ a: 1 }, { s: "Allocated" }] }));
});

test("first run setup, sign-in and permissions", async () => {
  const admin = client(), anon = client(), worker = client();
  assert.equal((await anon("/me")).status, 401);
  assert.equal((await anon("/status")).data.setup, true);
  const s = await admin("/setup", { method: "POST", body: { email: "Admin@x.com", password: "password1", full_name: "Ann" } });
  assert.equal(s.status, 200); assert.equal(s.data.role, "admin"); assert.equal(s.data.password_hash, undefined);
  assert.equal((await anon("/setup", { method: "POST", body: { email: "b@x.com", password: "password1" } })).status, 409);

  assert.equal((await admin("/users", { method: "POST", body: { email: "w@x.com", password: "password2", full_name: "Will" } })).status, 201);
  assert.equal((await worker("/login", { method: "POST", body: { email: "w@x.com", password: "wrong-pass" } })).status, 401);
  assert.equal((await worker("/login", { method: "POST", body: { email: "W@X.com", password: "password2" } })).status, 200);

  // Entities: create, bulk, list with sort/limit/skip, filter, update.
  const a = await worker("/entities/Asset", { method: "POST", body: { tag: "LP-1", status: "In Stock", id: "evil" } });
  assert.equal(a.status, 201); assert.notEqual(a.data.id, "evil"); assert.equal(a.data.created_by, "w@x.com");
  const bulk = await worker("/entities/Asset", { method: "POST", body: [{ tag: "LP-2" }, { tag: "LP-3", status: "Allocated" }] });
  assert.equal(bulk.data.length, 2);
  assert.deepEqual((await worker("/entities/Asset?sort=-tag&limit=2&skip=0")).data.map((x) => x.tag), ["LP-3", "LP-2"]);
  const f = await worker("/entities/Asset?q=" + encodeURIComponent(JSON.stringify({ status: "Allocated" })));
  assert.deepEqual(f.data.map((x) => x.tag), ["LP-3"]);
  const u = await worker(`/entities/Asset/${a.data.id}`, { method: "PUT", body: { status: "Allocated", _expected_version: a.data._version } });
  assert.equal(u.data.status, "Allocated"); assert.equal(u.data.tag, "LP-1");

  // Admin-only operations.
  assert.equal((await worker(`/entities/Asset/${a.data.id}`, { method: "DELETE" })).status, 403);
  assert.equal((await worker("/entities/AppSettings", { method: "POST", body: { key: "main" } })).status, 403);
  const ev = await worker("/entities/AssetEvent", { method: "POST", body: { tag: "LP-1", action: "x" } });
  assert.equal((await worker(`/entities/AssetEvent/${ev.data.id}`, { method: "PUT", body: { action: "y" } })).status, 403);
  assert.equal((await worker("/users", { method: "POST", body: { email: "z@x.com", password: "password3" } })).status, 403);
  assert.equal((await admin(`/entities/Asset/${a.data.id}`, { method: "DELETE" })).status, 200);
  assert.equal((await worker("/entities/Nope")).status, 404);

  // Prefs and users list.
  assert.equal((await worker("/me", { method: "PUT", body: { ui_skin: "B", ui_theme: "dark" } })).data.ui_skin, "B");
  assert.equal((await worker("/users")).data.length, 2);

  // Password change needs the current password, then signs out other sessions.
  assert.equal((await worker("/me", { method: "PUT", body: { password: "newpassword", current_password: "nope" } })).status, 400);
  assert.equal((await worker("/me", { method: "PUT", body: { password: "newpassword", current_password: "password2" } })).status, 200);
  assert.equal((await worker("/me")).status, 401);

  // Can't drop the last admin; logout ends the session.
  const me = (await admin("/me")).data;
  assert.equal((await admin(`/users/${me.id}`, { method: "PUT", body: { role: "user" } })).status, 400);
  await admin("/logout", { method: "POST" });
  assert.equal((await admin("/me")).status, 401);
});

test("non-JSON writes are refused", async () => {
  const res = await fetch(base + "/login", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "email=a" });
  assert.equal(res.status, 415);
});

test("import keeps ids and dates", () => {
  store.importMany("Person", [{ id: "p1", name: "Pat", created_date: "2025-01-01T00:00:00.000Z" }]);
  store.importMany("Person", [{ id: "p1", name: "Pat B", created_date: "2025-01-01T00:00:00.000Z" }]);
  const p = store.get("Person", "p1");
  assert.equal(p.name, "Pat B"); assert.equal(p.created_date, "2025-01-01T00:00:00.000Z");
});

test("reminders: due tomorrow and late, each sent once", async () => {
  const d = makeStore(openDb(":memory:")), au = makeAuth(openDb(":memory:"));
  au.createUser({ email: "boss@x.com", password: "password1", role: "admin", full_name: "Boss" });
  d.create("Asset", { tag: "LP-9", status: "Allocated", expected_delivery: "2026-03-11", person_name: "Pat", tracking_number: "1Z999", carrier: "UPS" });
  d.create("Asset", { tag: "LP-8", status: "Unreturned", recovery_due: "2026-03-01", person_name: "Sam" });
  d.create("Asset", { tag: "LP-7", status: "Allocated", expected_delivery: "2026-03-20" });
  const now = new Date("2026-03-10T15:00:00Z");
  const dry = await runReminders({ store: d, auth: au, appUrl: "http://x", dryRun: true, now });
  assert.equal(dry.reminders.length, 2);
  assert.deepEqual(dry.emails.map((e) => e.to), ["boss@x.com"]);
  const sent = [];
  const r = await runReminders({ store: d, auth: au, appUrl: "http://x", now, send: async (m) => sent.push(m) });
  assert.equal(r.sent, 1); assert.match(sent[0].subject, /1 late, 1 due tomorrow/); assert.match(sent[0].body, /ups\.com/);
  const again = await runReminders({ store: d, auth: au, appUrl: "http://x", now, send: async (m) => sent.push(m) });
  assert.equal(again.reminders, 0); assert.equal(sent.length, 1);
});
