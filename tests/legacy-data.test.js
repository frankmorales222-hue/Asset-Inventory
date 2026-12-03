// Values below are real examples from the Base44 inventory (copied from the Excel workbook).
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { openDb, makeStore, matches } from "../server/db.js";
import { makeAuth } from "../server/auth.js";
import { createServer } from "../server/app.js";
import { importFromBase44 } from "../server/importer.js";
import { normalizeDate } from "../server/validation.js";

const admin = { id: "admin-id", email: "admin@example.com", role: "admin" };
const legacyAssets = [
  { id: "a1", tag: "INFXHOU-LP-0250", type: "Laptop", entity: "Infinx Inc", status: "Allocated", since: "8.17.26", person_email: "ashley mancia@infinx.com", person_name: "Ashley Mancia" },
  { id: "a2", tag: "JNCN984", type: "Laptop", entity: "Infinx Inc", status: "Allocated", since: "10-12-2026`" },
  { id: "a3", tag: "INFXHOU-LP-0264", type: "Laptop", entity: "Infinx Inc", status: "Allocated", since: "Replacement" },
  { id: "a4", tag: null, type: "Monitor", entity: "Infinx Inc", status: "Allocated", person_email: "n\\a", person_name: "Shared" },
];
const legacyPeople = [
  { id: "p1", name: "Shared", email: "n\\a" },
  { id: "p2", name: "Taylor Schmidt", email: "taylor.schmidt#ni2health.com" },
  { id: "p3", name: "ACSMD\\jforest", email: "medical coding specialist" },
];

test("readable spreadsheet dates are converted; unreadable ones are left alone", () => {
  const cases = {
    "8.17.26": "2026-08-17", "10-12-2026`": "2026-10-12", "8/31/2026": "2026-08-31", "17.8.26": "2026-08-17",
    "2026-08-17": "2026-08-17", "2026-08-17T14:00:00.000Z": "2026-08-17", "2026/8/7": "2026-08-07", "45890": "2025-08-21",
    "Replacement": null, "2/30/26": null, "2026-02-30": null, "": null, "13.13.26": null,
  };
  for (const [input, want] of Object.entries(cases)) assert.equal(normalizeDate(input), want, input);
});

test("Copy from Base44 accepts real legacy values and reports them", async () => {
  const srv = http.createServer((req, res) => {
    const entity = new URL(req.url, "http://x").pathname.split("/").pop();
    const rows = { Asset: legacyAssets, Person: legacyPeople }[entity] || [];
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(new URL(req.url, "http://x").searchParams.get("skip") === "0" ? rows : []));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  try {
    const r = await importFromBase44({ store, auth, token: "t", base: `http://127.0.0.1:${srv.address().port}` });
    assert.equal(store.count("Asset"), 4); assert.equal(store.count("Person"), 3);
    assert.equal(store.get("Asset", "a1").since, "2026-08-17");
    assert.equal(store.get("Asset", "a2").since, "2026-10-12");
    assert.equal(store.get("Asset", "a3").since, "Replacement");
    assert.equal(store.get("Person", "p1").email, "n\\a");
    assert.deepEqual([r.cleanup.dates_fixed, r.cleanup.dates_kept, r.cleanup.emails_kept], [2, 1, 5]);
    assert.ok(r.cleanup.examples.some((x) => x.where === "INFXHOU-LP-0264" && x.value === "Replacement"));
  } finally { srv.close(); db.close(); }
});

test("Excel replacement accepts real legacy values and reports them", () => {
  const db = openDb(":memory:"), store = makeStore(db);
  try {
    const r = store.replaceInventory({ assets: legacyAssets.map(({ id, ...a }) => a), people: legacyPeople.map(({ id, ...p }) => p) }, admin);
    assert.equal(r.assets, 4); assert.equal(store.count("Asset"), 4);
    assert.deepEqual([r.cleanup.dates_fixed, r.cleanup.dates_kept, r.cleanup.emails_kept], [2, 1, 5]);
    assert.ok(store.all("Asset").some((a) => a.since === "Replacement"));
  } finally { db.close(); }
});

test("devices with legacy values can still be edited; new input is still checked", () => {
  const db = openDb(":memory:"), store = makeStore(db);
  try {
    store.importMany("Asset", legacyAssets);
    db.prepare("UPDATE records SET data = json_set(data, '$.since', '8.17.26') WHERE id = 'a1'").run(); // as stored by 1.1.0 and earlier
    // Editing an unrelated field works even though since / person_email are legacy values.
    assert.equal(store.audited("Asset", "update", "a1", { notes: "battery replaced", _expected_version: 0 }, admin).notes, "battery replaced");
    assert.equal(store.audited("Asset", "update", "a4", { notes: "desk 4", person_email: "n\\a", _expected_version: 0 }, admin).notes, "desk 4");
    // A date typed the US way is saved as YYYY-MM-DD.
    assert.equal(store.audited("Asset", "update", "a3", { since: "8/31/26", _expected_version: 0 }, admin).since, "2026-08-31");
    // Newly typed bad values are still rejected.
    assert.throws(() => store.audited("Asset", "update", "a1", { person_email: "not an email", _expected_version: 1 }, admin), { status: 400 });
    assert.throws(() => store.audited("Asset", "update", "a1", { since: "Replacement", _expected_version: 1 }, admin), { status: 400 });
    assert.throws(() => store.audited("Asset", "create", null, { tag: "NEW", ship_date: "2026-02-30" }, admin), { status: 400 });
  } finally { db.close(); }
});

test("audit records are hidden from the activity query, and the fast query matches the slow one", () => {
  const db = openDb(":memory:"), store = makeStore(db);
  try {
    const a = store.audited("Asset", "create", null, { tag: "LP-1", status: "In Stock" }, admin);
    store.audited("Asset", "update", a.id, { status: "Allocated", _expected_version: 1 }, admin);
    store.create("AssetEvent", { tag: "LP-1", action: "Assigned", detail: "to Pat", asset_id: a.id }, admin);
    store.create("AssetEvent", { tag: "X", detail: "no action field" }, admin);
    const AUDIT = ["Asset create", "Asset update", "Asset delete", "Person create", "Person update", "Person delete"];
    const fast = store.find("AssetEvent", { query: { action: { $nin: AUDIT } }, sort: "-created_date", limit: 200 });
    const slow = store.all("AssetEvent").filter((r) => matches(r, { action: { $nin: AUDIT } }));
    assert.deepEqual(fast.map((e) => e.id).sort(), slow.map((e) => e.id).sort());
    assert.deepEqual(fast.map((e) => e.action ?? null).sort(), ["Assigned", null]);
    assert.equal(store.find("AssetEvent", { query: { asset_id: a.id, action: { $nin: AUDIT } } }).length, 1);
    assert.ok(store.all("AssetEvent").filter((e) => AUDIT.includes(e.action)).every((e) => e.audit === true));
  } finally { db.close(); }
});

test("one account's wrong passwords don't lock out other people on the same network address", async () => {
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  auth.createUser({ email: "a@example.com", password: "password1" });
  auth.createUser({ email: "b@example.com", password: "password1" });
  const server = createServer({ store, auth, loginLimit: 2 });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const login = (email, password) => fetch(`http://127.0.0.1:${server.address().port}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }).then((r) => r.status);
  try {
    assert.equal(await login("a@example.com", "wrong"), 401);
    assert.equal(await login("a@example.com", "wrong"), 401);
    assert.equal(await login("a@example.com", "password1"), 429); // that account is paused
    assert.equal(await login("b@example.com", "password1"), 200); // everyone else can still sign in
    // Spraying many accounts from one address still hits the looser per-address cap (2 x 10).
    let last;
    for (let i = 0; i < 20; i++) last = await login(`nobody${i}@example.com`, "wrong");
    assert.equal(last, 429);
  } finally { await new Promise((r) => server.close(r)); db.close(); }
});
