import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, makeStore } from "../server/db.js";
import { makeAuth } from "../server/auth.js";
import { createServer } from "../server/app.js";

// Group actions (offboarding, assigning a laptop with its monitors, bulk edits) go through
// POST /api/batch: every device and history entry is saved, or none is.
async function setup() {
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  auth.createUser({ email: "admin@example.com", password: "password1", role: "admin" });
  auth.createUser({ email: "viewer@example.com", password: "password1", role: "viewer" });
  const server = createServer({ store, auth });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const as = async (email) => {
    const r = await fetch(base + "/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "password1" }) });
    const cookie = r.headers.get("set-cookie").split(";")[0];
    return async (path, body) => {
      const res = await fetch(base + path, { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
      const t = await res.text();
      return { status: res.status, data: t ? JSON.parse(t) : null };
    };
  };
  const close = () => new Promise((r) => server.close(r)).then(() => db.close());
  return { store, as, close };
}

test("a batch saves every device and its history together", async () => {
  const { store, as, close } = await setup();
  try {
    const admin = await as("admin@example.com");
    const [a, b] = (await admin("/entities/Asset", [{ tag: "LP-1", status: "Allocated" }, { tag: "MO-1", status: "Allocated" }])).data;
    const r = await admin("/batch", {
      updates: [a, b].map((x) => ({ id: x.id, data: { status: "Unreturned", recovery_due: "2026-12-31", _expected_version: x._version } })),
      events: [a, b].map((x) => ({ asset_id: x.id, tag: x.tag, action: "Unreturned", detail: "offboarded" })),
    });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.assets.map((x) => x.status), ["Unreturned", "Unreturned"]);
    assert.equal(r.data.events.length, 2);
    assert.equal(store.get("Asset", a.id).recovery_due, "2026-12-31");
    const shown = store.find("AssetEvent", { query: { action: "Unreturned" } });
    assert.equal(shown.length, 2); assert.equal(shown[0].created_by, "admin@example.com");
    // each device change also has its database audit record
    assert.equal(store.find("AssetEvent", { query: { action: "Asset update" } }).length, 2);
  } finally { await close(); }
});

test("one stale device rolls back the whole batch", async () => {
  const { store, as, close } = await setup();
  try {
    const admin = await as("admin@example.com");
    const [a, b, c] = (await admin("/entities/Asset", [{ tag: "A", status: "In Stock" }, { tag: "B", status: "In Stock" }, { tag: "C", status: "In Stock" }])).data;
    // someone else edits B first
    store.audited("Asset", "update", b.id, { notes: "changed elsewhere", _expected_version: b._version }, { email: "other@example.com" });
    const eventsBefore = store.count("AssetEvent");
    const r = await admin("/batch", {
      updates: [a, b, c].map((x) => ({ id: x.id, data: { entity: "Ni2", _expected_version: x._version } })),
      events: [a, b, c].map((x) => ({ asset_id: x.id, tag: x.tag, action: "Edited", detail: "entity: → Ni2" })),
    });
    assert.equal(r.status, 409);
    assert.match(r.data.error, /^B: .*changed/);
    for (const x of [a, b, c]) assert.notEqual(store.get("Asset", x.id).entity, "Ni2");
    assert.equal(store.get("Asset", a.id)._version, a._version);
    assert.equal(store.count("AssetEvent"), eventsBefore, "no history entries or audit records were left behind");
  } finally { await close(); }
});

test("an invalid value or a missing device rolls back too", async () => {
  const { store, as, close } = await setup();
  try {
    const admin = await as("admin@example.com");
    const [a, b] = (await admin("/entities/Asset", [{ tag: "A" }, { tag: "B" }])).data;
    let r = await admin("/batch", { updates: [
      { id: a.id, data: { notes: "ok", _expected_version: a._version } },
      { id: b.id, data: { status: "Borrowed", _expected_version: b._version } },
    ] });
    assert.equal(r.status, 400);
    r = await admin("/batch", { updates: [
      { id: a.id, data: { notes: "ok", _expected_version: a._version } },
      { id: "gone", data: { notes: "x", _expected_version: 1 } },
    ] });
    assert.equal(r.status, 404);
    assert.equal(store.get("Asset", a.id).notes, undefined);
  } finally { await close(); }
});

test("batch input is checked, and viewers can't use it", async () => {
  const { as, close } = await setup();
  try {
    const admin = await as("admin@example.com"), viewer = await as("viewer@example.com");
    const a = (await admin("/entities/Asset", { tag: "A" })).data;
    assert.equal((await admin("/batch", {})).status, 400);
    assert.equal((await admin("/batch", { updates: "x" })).status, 400);
    assert.equal((await admin("/batch", { updates: [{ id: a.id, data: { notes: "x" } }] })).status, 428);
    assert.equal((await admin("/batch", { updates: [{ id: a.id, data: { notes: "x", _expected_version: 1 } }, { id: a.id, data: { notes: "y", _expected_version: 1 } }] })).status, 400);
    assert.equal((await viewer("/batch", { updates: [{ id: a.id, data: { notes: "x", _expected_version: 1 } }] })).status, 403);
  } finally { await close(); }
});
