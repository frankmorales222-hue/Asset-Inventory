// Sets a new password for a user, or creates an admin if the email is new.
//   npm run reset-password -- you@company.com NewPassword123
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb } from "../server/db.js";
import { makeAuth } from "../server/auth.js";

const [email, password] = process.argv.slice(2);
if (!email || !password) { console.error("Usage: npm run reset-password -- <email> <new password>"); process.exit(1); }
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const db = openDb(path.resolve(root, process.env.DB_FILE || "data/inventory.db"));
const auth = makeAuth(db);
try {
  const u = auth.getUserByEmail(email);
  if (u) { auth.updateUser(u.id, { password }); console.log(`Password changed for ${u.email}.`); }
  else { auth.createUser({ email, password, role: "admin", full_name: "" }); console.log(`Created admin ${email}.`); }
} catch (e) { console.error(e.message); process.exitCode = 1; } finally { db.close(); }
