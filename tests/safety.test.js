import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openDb, makeStore } from "../server/db.js";
import { makeAuth } from "../server/auth.js";
import { createServer } from "../server/app.js";
import { makeBackups } from "../server/backups.js";
import { runReminders, nextReminderDelay } from "../server/reminders.js";
import { runStockAlerts } from "../server/stock-alerts.js";
import { validateRecord } from "../server/validation.js";
import ExcelJS from "exceljs";
import { buildWorkbook, parseWorkbook, MASTER_HEADERS } from "../web/inventory/excel.js";

const admin = { email: "admin@example.com", role: "admin" };

test("replacement rolls back every record on a mid-import database failure", () => {
  const db = openDb(":memory:"), store = makeStore(db);
  try {
    const original = store.create("Asset", { tag: "ORIGINAL" }, admin);
    store.create("Person", { email: "original@example.com" }, admin);
    db.exec(`CREATE TRIGGER fail_import BEFORE INSERT ON records WHEN json_extract(NEW.data, '$.tag') = 'FAIL' BEGIN SELECT RAISE(ABORT, 'simulated disk failure'); END;`);
    assert.throws(() => store.replaceInventory({
      assets: [{ tag: "OK" }, { tag: "FAIL" }], people: [{ email: "new@example.com" }],
    }, admin), /simulated disk failure/);
    assert.equal(store.count("Asset"), 1);
    assert.equal(store.get("Asset", original.id).tag, "ORIGINAL");
    assert.equal(store.all("Person")[0].email, "original@example.com");
    assert.equal(store.count("AssetEvent"), 0);
  } finally { db.close(); }
});

test("asset mutation and audit are atomic; stale versions cannot overwrite assignments", () => {
  const db = openDb(":memory:"), store = makeStore(db);
  try {
    const asset = store.audited("Asset", "create", null, { tag: "A", status: "In Stock" }, admin);
    const next = store.audited("Asset", "update", asset.id, { status: "Allocated", _expected_version: 1 }, admin);
    assert.equal(next._version, 2);
    assert.throws(() => store.audited("Asset", "update", asset.id, { status: "Lost", _expected_version: 1 }, admin), { status: 409 });
    assert.equal(store.get("Asset", asset.id).status, "Allocated");
    assert.equal(store.count("AssetEvent"), 2);
    db.exec(`CREATE TRIGGER fail_audit BEFORE INSERT ON records WHEN NEW.entity = 'AssetEvent' BEGIN SELECT RAISE(ABORT, 'audit unavailable'); END;`);
    assert.throws(() => store.audited("Asset", "update", asset.id, { status: "Lost" }, admin), /audit unavailable/);
    assert.equal(store.get("Asset", asset.id).status, "Allocated");
  } finally { db.close(); }
});

test("backup contains committed WAL data, can be opened, and retention is enforced", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "inventory-backup-test-"));
  const db = openDb(path.join(directory, "live.db")), store = makeStore(db);
  try {
    store.create("Asset", { tag: "BACKED-UP" }, admin);
    const backups = makeBackups(db, path.join(directory, "backups"), 2);
    const copy = backups.create();
    const restored = openDb(path.join(directory, "backups", copy.name));
    try {
      assert.equal(makeStore(restored).all("Asset")[0].tag, "BACKED-UP");
      assert.equal(restored.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    } finally { restored.close(); }
    const target = path.join(directory, "restored.db");
    const restore = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/restore-backup.js", import.meta.url)), path.join(directory, "backups", copy.name), target], { encoding: "utf8" });
    assert.equal(restore.status, 0, restore.stderr);
    const restoredCopy = openDb(target);
    try { assert.equal(makeStore(restoredCopy).all("Asset")[0].tag, "BACKED-UP"); } finally { restoredCopy.close(); }
    const refuse = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/restore-backup.js", import.meta.url)), path.join(directory, "backups", copy.name), target], { encoding: "utf8" });
    assert.notEqual(refuse.status, 0);
    assert.match(refuse.stderr, /already exists/);
    backups.create(); backups.create();
    assert.equal(backups.status().count, 2);
  } finally { db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
});

test("partial reminder failures retry only the failed recipient", async () => {
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  try {
    store.create("AppSettings", { key: "main", ship_emails: ["ok@example.com", "fail@example.com"] });
    const a = store.create("Asset", { tag: "A", status: "Allocated", expected_delivery: "2026-03-11" });
    const calls = [], now = new Date("2026-03-10T15:00:00Z");
    const first = await runReminders({ store, auth, now, appUrl: "http://local", send: async ({ to }) => {
      calls.push(to); if (to === "fail@example.com") throw new Error("SMTP unavailable");
    } });
    assert.equal(first.failed.length, 1);
    assert.equal(store.get("Asset", a.id).reminded_due, undefined);
    const retry = [];
    await runReminders({ store, auth, now, appUrl: "http://local", send: async ({ to }) => retry.push(to) });
    assert.deepEqual(retry, ["fail@example.com"]);
    const again = await runReminders({ store, auth, now, appUrl: "http://local", send: async () => assert.fail("duplicate email") });
    assert.equal(again.reminders, 0);
  } finally { db.close(); }
});

test("overlapping reminder runs share one delivery operation", async () => {
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  try {
    store.create("AppSettings", { key: "main", ship_emails: ["it@example.com"] });
    store.create("Asset", { status: "Unreturned", recovery_due: "2026-03-01" });
    let release, count = 0;
    const gate = new Promise((resolve) => { release = resolve; });
    const options = { store, auth, now: new Date("2026-03-10T15:00:00Z"), send: async () => { count++; await gate; } };
    const a = runReminders(options), b = runReminders(options);
    release(); await Promise.all([a, b]);
    assert.equal(count, 1);
  } finally { db.close(); }
});

test("reminder scheduling honors Eastern time and daylight saving", () => {
  for (const [from, expected] of [
    ["2026-01-02T00:00:00Z", "2026-01-02T13:07:00Z"],
    ["2026-07-02T00:00:00Z", "2026-07-02T12:07:00Z"],
    ["2026-03-08T00:00:00Z", "2026-03-08T12:07:00Z"],
  ]) {
    const now = new Date(from);
    assert.equal(new Date(+now + nextReminderDelay(now, "08:07", "America/New_York")).toISOString(), new Date(expected).toISOString());
  }
});

test("stock alerts retry failed recipients, deduplicate concurrent checks, and reset after replenishment", async () => {
  const db = openDb(":memory:"), store = makeStore(db);
  try {
    store.create("AppSettings", { key: "main", targets: { Laptop: { target: 5, alert: 2 } }, alert_emails: ["ok@example.com", "fail@example.com"] });
    const delivered = [];
    const first = await runStockAlerts({ store, send: async ({ to }) => {
      if (to === "fail@example.com") throw new Error("SMTP failed");
      delivered.push(to);
    } });
    assert.equal(first.failed.length, 1);
    assert.equal(store.all("StockAlert")[0].notified_at, undefined);
    await Promise.all([1, 2].map(() => runStockAlerts({ store, send: async ({ to }) => delivered.push(to) })));
    assert.deepEqual(delivered, ["ok@example.com", "fail@example.com"]);
    assert.ok(store.all("StockAlert")[0].notified_at);
    for (let i = 0; i < 3; i++) store.create("Asset", { type: "Laptop", status: "In Stock" });
    await runStockAlerts({ store, send: async () => assert.fail("stock is replenished") });
    assert.equal(store.all("StockAlert")[0].active, false);
    for (const a of store.all("Asset")) store.update("Asset", a.id, { status: "Allocated" });
    await runStockAlerts({ store, send: async ({ to }) => delivered.push(to) });
    assert.equal(delivered.length, 4);
  } finally { db.close(); }
});

test("invalid fields, impossible dates and malformed filters fail explicitly", () => {
  for (const data of [null, [], { status: "Invalid" }, { tag: {} }, { ship_date: "2026-02-30" }, { person_email: "bad" }]) {
    assert.throws(() => validateRecord("Asset", data), { status: 400 });
  }
  const db = openDb(":memory:"), store = makeStore(db);
  try {
    for (const query of [{ $or: {} }, { tag: { $in: 4 } }, { tag: { $unknown: 1 } }]) {
      assert.throws(() => store.find("Asset", { query }), { status: 400 });
    }
  } finally { db.close(); }
});

test("viewer writes are rejected, imports require a backup, and login is rate limited", async () => {
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  auth.createUser({ email: "viewer@example.com", password: "password1", role: "viewer" });
  auth.createUser({ ...admin, password: "password1" });
  const server = createServer({ store, auth, loginLimit: 2 });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const request = (url, body, cookie) => fetch(base + url, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", cookie: cookie || "" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  try {
    const login = await request("/login", { email: "viewer@example.com", password: "password1" });
    const cookie = login.headers.get("set-cookie").split(";")[0];
    assert.equal((await request("/entities/Asset", undefined, cookie)).status, 200);
    assert.equal((await request("/entities/Asset", { tag: "NO" }, cookie)).status, 403);
    assert.equal((await request("/email", { to: "a@b.com", subject: "NO" }, cookie)).status, 403);
    const a = await request("/login", { email: admin.email, password: "password1" });
    const ac = a.headers.get("set-cookie").split(";")[0];
    assert.equal((await request("/import-excel", { confirm_replace: true, assets: [{ tag: "A" }], people: [] }, ac)).status, 503);
    for (let i = 0; i < 2; i++) assert.equal((await request("/login", { email: "viewer@example.com", password: "incorrect" })).status, 401);
    assert.equal((await request("/login", { email: "viewer@example.com", password: "incorrect" })).status, 429);
  } finally { await new Promise((resolve) => server.close(resolve)); db.close(); }
});

test("HTTP Excel replacement requires confirmation, backs up first and records history", async () => {
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  auth.createUser({ ...admin, password: "password1" });
  const original = store.create("Asset", { tag: "OLD" });
  let copies = 0;
  const server = createServer({ store, auth, backups: {
    create() { assert.ok(store.get("Asset", original.id)); copies++; return { name: "verified-test-backup.db" }; },
  } });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  try {
    const login = await fetch(base + "/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: admin.email, password: "password1" }) });
    const headers = { "Content-Type": "application/json", cookie: login.headers.get("set-cookie").split(";")[0] };
    const body = { assets: [{ tag: "NEW", status: "In Stock" }], people: [] };
    const rejected = await fetch(base + "/import-excel", { method: "POST", headers, body: JSON.stringify(body) });
    assert.equal(rejected.status, 400); assert.equal(copies, 0);
    const imported = await fetch(base + "/import-excel", { method: "POST", headers, body: JSON.stringify({ ...body, confirm_replace: true }) });
    assert.equal(imported.status, 200);
    assert.equal(copies, 1);
    assert.equal(store.all("Asset")[0].tag, "NEW");
    assert.equal(store.get("Asset", original.id), null);
    assert.equal(store.all("AssetEvent")[0].action, "Imported");
  } finally { await new Promise((resolve) => server.close(resolve)); db.close(); }
});

test("Excel import/export preserves assets and changed monitor serials", async () => {
  const original = new Array(MASTER_HEADERS.length).fill("");
  original[0] = "Laptop"; original[2] = "LP-1"; original[3] = "SERIAL";
  original[6] = "MON-1"; original[7] = "OLD"; original[12] = "Allocated";
  const assets = [
    { id: "a", tag: "LP-1", serial: "SERIAL", type: "Laptop", entity: "Team", status: "Allocated", row_no: 2, xl: original },
    { id: "m", tag: "MON-1", serial: "NEW", type: "Monitor", entity: "Team", status: "Allocated", parent_tag: "LP-1", parent_row: 2, monitor_slot: 1 },
    { id: "d", tag: "DISABLED", type: "Laptop", entity: "Team", status: "Disabled" },
  ];
  const workbook = await buildWorkbook(ExcelJS, { assets, peopleByEmail: new Map() });
  assert.equal(workbook.getWorksheet("US Master Inventory").getCell("H2").value, "NEW");
  assert.equal(workbook.getWorksheet("Summary For Management").getCell("H2").value, "Disabled");
  const buffer = await workbook.xlsx.writeBuffer();
  const parsed = await parseWorkbook(ExcelJS, buffer);
  assert.equal(parsed.assets.length, 3);
  assert.equal(parsed.assets.find((a) => a.tag === "MON-1").serial, "NEW");
  assert.equal(parsed.assets.find((a) => a.tag === "DISABLED").status, "Disabled");
});
