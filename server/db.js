// SQLite storage for Asset Inventory.
// Every app record lives in one table as JSON, keyed by entity name, so the
// browser code keeps the same list / filter / create / update / delete calls
// it used against Base44. Users and sessions get their own tables.
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { validateRecord, validateFilter } from "./validation.js";

export const ENTITIES = ["Asset", "Person", "AssetEvent", "AppSettings", "StockAlert"];

export const newId = () => randomBytes(12).toString("hex");
export const nowIso = () => new Date().toISOString();

export function openDb(file) {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS records (
      entity TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      PRIMARY KEY (entity, id)
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user',
      password_hash TEXT NOT NULL,
      ui_skin TEXT NOT NULL DEFAULT '',
      ui_theme TEXT NOT NULL DEFAULT '',
      created_date TEXT NOT NULL,
      updated_date TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS records_created ON records(entity, json_extract(data, '$.created_date'), id);
    CREATE INDEX IF NOT EXISTS records_updated ON records(entity, json_extract(data, '$.updated_date'), id);
    CREATE INDEX IF NOT EXISTS records_status ON records(entity, json_extract(data, '$.status'));
    CREATE INDEX IF NOT EXISTS records_asset_history ON records(entity, json_extract(data, '$.asset_id'), json_extract(data, '$.created_date'), id);
  `);
  return db;
}

// ---- generic entity store -------------------------------------------------

function cmp(a, b) {
  const an = a === undefined || a === null || a === "";
  const bn = b === undefined || b === null || b === "";
  if (an || bn) return an === bn ? 0 : an ? -1 : 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

export function sortRows(rows, sort) {
  if (!sort) return rows;
  const desc = sort.startsWith("-");
  const key = desc ? sort.slice(1) : sort;
  return rows.sort((x, y) => (desc ? -1 : 1) * cmp(x[key], y[key]));
}

// Mongo-style filter: plain equality plus $gt/$gte/$lt/$lte/$ne/$in/$nin/$exists, $or/$and.
export function matches(row, query) {
  if (!query) return true;
  for (const [k, cond] of Object.entries(query)) {
    if (k === "$or") { if (!cond.some((q) => matches(row, q))) return false; continue; }
    if (k === "$and") { if (!cond.every((q) => matches(row, q))) return false; continue; }
    const v = row[k];
    if (cond && typeof cond === "object" && !Array.isArray(cond)) {
      for (const [op, x] of Object.entries(cond)) {
        const has = v !== undefined && v !== null;
        if (op === "$gt" && !(has && cmp(v, x) > 0)) return false;
        if (op === "$gte" && !(has && cmp(v, x) >= 0)) return false;
        if (op === "$lt" && !(has && cmp(v, x) < 0)) return false;
        if (op === "$lte" && !(has && cmp(v, x) <= 0)) return false;
        if (op === "$ne" && v === x) return false;
        if (op === "$in" && !x.includes(v)) return false;
        if (op === "$nin" && x.includes(v)) return false;
        if (op === "$exists" && has !== !!x) return false;
      }
    } else if (v !== cond) return false;
  }
  return true;
}

export function makeStore(db) {
  const qAll = db.prepare("SELECT data FROM records WHERE entity = ?");
  const qOne = db.prepare("SELECT data FROM records WHERE entity = ? AND id = ?");
  const qIns = db.prepare("INSERT INTO records (entity, id, data) VALUES (?, ?, ?)");
  const qUpd = db.prepare("UPDATE records SET data = ? WHERE entity = ? AND id = ?");
  const qDel = db.prepare("DELETE FROM records WHERE entity = ? AND id = ?");
  const qCount = db.prepare("SELECT COUNT(*) AS n FROM records WHERE entity = ?");

  let transactionId = 0;
  const tx = (fn) => {
    const name = `inventory_tx_${++transactionId}`;
    db.exec(`SAVEPOINT ${name}`);
    try { const r = fn(); db.exec(`RELEASE ${name}`); return r; }
    catch (e) { db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`); throw e; }
  };

  const all = (entity) => qAll.all(entity).map((r) => JSON.parse(r.data));

  function find(entity, { query, sort, limit, skip } = {}) {
    if (query) validateFilter(query);
    const pagination = (value, fallback) => {
      if (value === undefined || value === null || value === "") return fallback;
      if (!Number.isSafeInteger(Number(value)) || Number(value) < 0) throw Object.assign(new Error("Pagination must use non-negative whole numbers"), { status: 400 });
      return Number(value);
    };
    const offset = pagination(skip, 0), count = pagination(limit, -1);
    const fields = new Set(["status", "type", "entity", "person_email", "asset_id", "key"]);
    const entries = Object.entries(query || {});
    const key = sort?.replace(/^-/, "");
    if ((!sort || ["created_date", "updated_date"].includes(key)) && entries.every(([field, value]) => fields.has(field) && typeof value === "string")) {
      const clauses = entries.map(([field]) => `json_extract(data, '$.${field}') = ?`);
      const order = sort ? `json_extract(data, '$.${key}') ${sort.startsWith("-") ? "DESC" : "ASC"}, id` : "rowid";
      return db.prepare(`SELECT data FROM records WHERE entity = ?${clauses.length ? " AND " + clauses.join(" AND ") : ""} ORDER BY ${order} LIMIT ? OFFSET ?`)
        .all(entity, ...entries.map(([, value]) => value), count, offset).map((r) => JSON.parse(r.data));
    }
    let rows = all(entity);
    if (query) rows = rows.filter((r) => matches(r, query));
    sortRows(rows, sort);
    const s = offset;
    const l = count < 0 ? rows.length : count;
    return rows.slice(s, s + l);
  }

  function get(entity, id) {
    const r = qOne.get(entity, id);
    return r ? JSON.parse(r.data) : null;
  }

  function clean(data) {
    const out = { ...data };
    for (const k of ["id", "created_date", "updated_date", "created_by", "created_by_id", "_version", "_expected_version"]) delete out[k];
    return out;
  }

  function insertOne(entity, data, user, keep = false) {
    validateRecord(entity, data);
    const t = nowIso();
    const rec = keep
      ? { ...data, id: data.id || newId(), created_date: data.created_date || t, updated_date: data.updated_date || t }
      : { ...clean(data), id: newId(), _version: 1, created_date: t, updated_date: t, created_by: user?.email || "", created_by_id: user?.id || "" };
    qIns.run(entity, rec.id, JSON.stringify(rec));
    return rec;
  }

  return {
    all,
    find,
    get,
    count: (entity) => qCount.get(entity).n,
    create: (entity, data, user) => insertOne(entity, data, user),
    bulkCreate: (entity, list, user) => tx(() => list.map((d) => insertOne(entity, d, user))),
    // Replacement is one transaction, including its audit record. No browser-side deletes.
    replaceInventory({ assets, people }, user) {
      if (!Array.isArray(assets) || !Array.isArray(people) || !assets.length) throw Object.assign(new Error("Import requires assets and people arrays, with at least one asset"), { status: 400 });
      assets.forEach((a) => validateRecord("Asset", a));
      people.forEach((p) => validateRecord("Person", p));
      return tx(() => {
        db.prepare("DELETE FROM records WHERE entity IN ('Asset', 'Person')").run();
        for (const p of people) insertOne("Person", p, user);
        for (const a of assets) insertOne("Asset", a, user);
        insertOne("AssetEvent", { tag: "IMPORT", action: "Imported", detail: `${assets.length} devices and ${people.length} people; replaced inventory` }, user);
        return { assets: assets.length, people: people.length };
      });
    },
    // A database-level audit record survives even if the browser closes during a write.
    audited(entity, operation, id, data, user) {
      if (operation !== "delete") validateRecord(entity, data);
      return tx(() => {
        const before = id ? get(entity, id) : null;
        let after;
        if (operation === "create") after = insertOne(entity, data, user);
        else if (!before) return null;
        else if (operation === "delete") qDel.run(entity, id);
        else {
          if (data._expected_version !== undefined && data._expected_version !== (before._version || 0)) throw Object.assign(new Error("This record changed. Reload before saving again."), { status: 409 });
          after = { ...before, ...clean(data), _version: (before._version || 0) + 1, updated_date: nowIso() };
          validateRecord(entity, after);
          qUpd.run(JSON.stringify(after), entity, id);
        }
        if (entity === "Asset" || entity === "Person") insertOne("AssetEvent", {
          asset_id: entity === "Asset" ? (after || before).id : undefined,
          tag: (after || before).tag || "", action: `${entity} ${operation}`,
          detail: `Recorded by ${user.email}`, before, after: after || null,
        }, user);
        return after || { ok: true };
      });
    },
    // Used by the Base44 import: keeps the original ids and dates.
    importMany: (entity, list) => tx(() => {
      let n = 0;
      for (const d of list) {
        if (d.id && qOne.get(entity, d.id)) qUpd.run(JSON.stringify(d), entity, d.id);
        else insertOne(entity, d, null, true);
        n++;
      }
      return n;
    }),
    update(entity, id, data) {
      const cur = get(entity, id);
      if (!cur) return null;
      const rec = { ...cur, ...clean(data), updated_date: nowIso() };
      validateRecord(entity, rec);
      qUpd.run(JSON.stringify(rec), entity, id);
      return rec;
    },
    remove(entity, id) {
      return qDel.run(entity, id).changes > 0;
    },
    tx,
  };
}
