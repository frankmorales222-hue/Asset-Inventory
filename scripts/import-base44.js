// Copies your Asset Inventory records from Base44 into the local data file.
//
//   npm run import-base44 -- --token <your Base44 token> [--users] [--base https://app.base44.com]
//
// Getting the token: open the app on Base44 while signed in, press F12, go to
// Console and run:  localStorage.getItem("base44_access_token")
// Copy the long value without the quotes.
//
// Running it again updates records that already exist (same id) and adds new ones.
// --users also creates a local sign-in for every Base44 user, with a temporary password
// printed below (admins keep admin).
import path from "node:path";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { openDb, makeStore, ENTITIES } from "../server/db.js";
import { makeAuth } from "../server/auth.js";

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf("--" + name); return i >= 0 ? args[i + 1] : def; };
const token = opt("token", process.env.BASE44_TOKEN);
const appId = opt("app", "6ae0c03bdab85ea87900b41e");
const base = opt("base", "https://app.base44.com").replace(/\/$/, "");
const withUsers = args.includes("--users");
if (!token) { console.error("Missing --token. See the top of scripts/import-base44.js for how to get it."); process.exit(1); }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const db = openDb(path.resolve(root, process.env.DB_FILE || "data/inventory.db"));
const store = makeStore(db);
const auth = makeAuth(db);

async function fetchAll(entity) {
  const out = [];
  for (let skip = 0; ; skip += 500) {
    const url = `${base}/api/apps/${appId}/entities/${entity}?limit=500&skip=${skip}&sort=created_date`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, "X-App-Id": appId, Accept: "application/json" } });
    if (res.status === 401 || res.status === 403) throw new Error(`Base44 refused the token (${res.status}). Copy a fresh one and try again.`);
    if (!res.ok) throw new Error(`${entity}: ${res.status} ${await res.text().catch(() => "")}`.slice(0, 300));
    const page = await res.json();
    const rows = Array.isArray(page) ? page : page.items || page.data || [];
    out.push(...rows);
    process.stdout.write(`\r${entity}: ${out.length.toLocaleString()} records`);
    if (rows.length < 500) break;
  }
  process.stdout.write("\n");
  return out;
}

try {
  for (const e of ENTITIES) {
    const rows = await fetchAll(e);
    store.importMany(e, rows);
  }
  if (withUsers) {
    const users = await fetchAll("User");
    const made = [];
    for (const u of users) {
      if (!u.email || auth.getUserByEmail(u.email)) continue;
      const pw = randomBytes(6).toString("base64url");
      auth.createUser({ email: u.email, full_name: u.full_name || "", role: u.role === "admin" ? "admin" : "user", password: pw + "!1" });
      made.push([u.email, pw + "!1", u.role === "admin" ? "admin" : "user"]);
    }
    if (made.length) { console.log("\nLocal sign-ins created (give each person their temporary password):"); for (const m of made) console.log(`  ${m[0]}  ${m[1]}  (${m[2]})`); }
    else console.log("No new users to create.");
  }
  console.log("\nDone. Counts in the local data file:");
  for (const e of ENTITIES) console.log(`  ${e}: ${store.count(e).toLocaleString()}`);
} catch (err) {
  console.error("\nImport stopped:", err.message);
  process.exitCode = 1;
} finally { db.close(); }
