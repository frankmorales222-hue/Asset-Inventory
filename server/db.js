// SQLite storage for Asset Inventory.
// Every app record lives in one table as JSON, keyed by entity name, so the
// browser code keeps the same list / filter / create / update / delete calls
// it used against Base44. Users and sessions get their own tables.
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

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

  const tx = (fn) => {
    db.exec("BEGIN");
    try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; }
  };

  const all = (entity) => qAll.all(entity).map((r) => JSON.parse(r.data));

  function find(entity, { query, sort, limit, skip } = {}) {
    let rows = all(entity);
    if (query) rows = rows.filter((r) => matches(r, query));
    sortRows(rows, sort);
    const s = Math.max(0, +skip || 0);
    const l = limit === undefined || limit === null || limit === "" ? rows.length : Math.max(0, +limit);
    return rows.slice(s, s + l);
  }

  function get(entity, id) {
    const r = qOne.get(entity, id);
    return r ? JSON.parse(r.data) : null;
  }

  function clean(data) {
    const out = { ...data };
    for (const k of ["id", "created_date", "updated_date", "created_by", "created_by_id"]) delete out[k];
    return out;
  }

  function insertOne(entity, data, user, keep = false) {
    const t = nowIso();
    const rec = keep
      ? { ...data, id: data.id || newId(), created_date: data.created_date || t, updated_date: data.updated_date || t }
      : { ...clean(data), id: newId(), created_date: t, updated_date: t, created_by: user?.email || "", created_by_id: user?.id || "" };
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
      qUpd.run(JSON.stringify(rec), entity, id);
      return rec;
    },
    remove(entity, id) {
      return qDel.run(entity, id).changes > 0;
    },
    tx,
  };
}
