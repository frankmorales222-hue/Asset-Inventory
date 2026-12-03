// Copies your Asset Inventory records from Base44 into the local data file.
// (The same thing is available in the app: Users page › Copy from Base44.)
//
//   npm run import-base44 -- --token <your Base44 token> [--users] [--base https://app.base44.com]
//
// Getting the token: open the app on Base44 while signed in, press F12, go to
// Console and run:  localStorage.getItem("base44_access_token")
// Copy the long value without the quotes.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, makeStore, ENTITIES } from "../server/db.js";
import { makeAuth } from "../server/auth.js";
import { importFromBase44, BASE44_APP_ID } from "../server/importer.js";

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : def; };
const token = opt("token", process.env.BASE44_TOKEN);
if (!token) { console.error("Missing --token. See the top of scripts/import-base44.js for how to get it."); process.exit(1); }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const db = openDb(path.resolve(root, process.env.DB_FILE || "data/inventory.db"));
const store = makeStore(db);
const auth = makeAuth(db);
try {
  const r = await importFromBase44({
    store, auth, token, appId: opt("app", BASE44_APP_ID), base: opt("base"), withUsers: args.includes("--users"),
    progress: (e, n) => process.stdout.write(`\r${e}: ${n.toLocaleString()} records   `),
  });
  console.log("\n\nCopied:"); for (const [e, n] of Object.entries(r.counts)) console.log(`  ${e}: ${n.toLocaleString()}`);
  if (r.users.length) { console.log("\nLocal sign-ins created (give each person their temporary password):"); for (const u of r.users) console.log(`  ${u.email}  ${u.password}  (${u.role})`); }
  console.log("\nTotals in the local data file:"); for (const e of ENTITIES) console.log(`  ${e}: ${store.count(e).toLocaleString()}`);
} catch (err) {
  console.error("\nImport stopped:", err.message);
  process.exitCode = 1;
} finally { db.close(); }
