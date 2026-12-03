// Restore into a NEW path only. Never overwrite an installed or running database.
import { DatabaseSync, backup } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const [source, target] = process.argv.slice(2);
if (!source || !target) throw new Error("Usage: node scripts/restore-backup.js BACKUP.db NEW-RESTORED.db");
if (!fs.existsSync(source)) throw new Error("Backup does not exist");
if (fs.existsSync(target)) throw new Error("Destination already exists. Choose a new path; existing data is never overwritten.");
const db = new DatabaseSync(path.resolve(source), { readOnly: true });
try {
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok") throw new Error("Backup integrity check failed");
  for (const name of ["records", "users", "sessions"]) {
    if (!db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)) throw new Error("Not an Asset Inventory backup");
  }
  fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
  await backup(db, path.resolve(target));
  console.log(`Restored and verified: ${path.resolve(target)}. Stop the app before switching DB_FILE to this restored copy.`);
} finally { db.close(); }
