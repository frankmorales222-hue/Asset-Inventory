import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { openDb, makeStore } from "../server/db.js";
import { makeAuth } from "../server/auth.js";
import { importFromBase44 } from "../server/importer.js";

// A stand-in for Base44's entity API.
function fakeBase44(data, token = "good") {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    seen.push({ path: u.pathname, appId: req.headers["x-app-id"] });
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401); return res.end("{}"); }
    const m = u.pathname.match(/^\/api\/apps\/([^/]+)\/entities\/([^/]+)$/);
    if (!m) { res.writeHead(404); return res.end(); }
    const rows = data[m[2]] || [];
    const skip = +u.searchParams.get("skip"), limit = +u.searchParams.get("limit");
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(rows.slice(skip, skip + limit)));
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, seen, base: `http://127.0.0.1:${srv.address().port}` })));
}

test("copies every page of every entity, keeps ids, creates users", async () => {
  const assets = Array.from({ length: 1203 }, (_, i) => ({ id: "a" + i, tag: "LP-" + i, created_date: "2025-01-01T00:00:00.000Z" }));
  const { srv, seen, base } = await fakeBase44({
    Asset: assets, Person: [{ id: "p1", name: "Pat" }], AppSettings: [{ id: "s1", key: "main" }],
    User: [{ email: "boss@x.com", full_name: "Boss", role: "admin" }, { email: "w@x.com", role: "user" }],
  });
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  auth.createUser({ email: "w@x.com", password: "password1" }); // already exists: left alone
  const r = await importFromBase44({ store, auth, token: '"good"', base, appId: "APP", withUsers: true });
  srv.close();
  assert.equal(r.counts.Asset, 1203); assert.equal(store.count("Asset"), 1203);
  assert.equal(store.get("Asset", "a1202").tag, "LP-1202");
  assert.equal(r.counts.Person, 1); assert.equal(r.counts.StockAlert, 0);
  assert.deepEqual(r.users.map((u) => [u.email, u.role]), [["boss@x.com", "admin"]]);
  assert.ok(auth.login("boss@x.com", r.users[0].password));
  assert.ok(seen.every((s) => s.appId === "APP" && s.path.startsWith("/api/apps/APP/")));
  assert.equal(seen.filter((s) => s.path.endsWith("/Asset")).length, 3);
});

test("a refused token changes nothing", async () => {
  const { srv, base } = await fakeBase44({ Asset: [{ id: "a1" }] }, "good");
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  await assert.rejects(importFromBase44({ store, auth, token: "bad", base }), /refused the token/);
  srv.close();
  assert.equal(store.count("Asset"), 0);
});
