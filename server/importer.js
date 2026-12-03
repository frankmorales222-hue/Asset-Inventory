// Copies records from the Base44 version of the app into the local data file.
import { randomBytes } from "node:crypto";
import { ENTITIES } from "./db.js";
import { summarizeIssues } from "./validation.js";

export const BASE44_APP_ID = "6ae0c03bdab85ea87900b41e";

async function fetchAll({ base, appId, token, entity, progress }) {
  const out = [];
  for (let skip = 0; skip < 1000000; skip += 500) {
    const url = `${base}/api/apps/${encodeURIComponent(appId)}/entities/${entity}?limit=500&skip=${skip}&sort=created_date`;
    let res;
    try { res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30000), headers: { Authorization: `Bearer ${token}`, "X-App-Id": appId, Accept: "application/json" } }); }
    catch (e) { throw Object.assign(new Error(`Couldn't reach Base44 at ${new URL(base).host}. Check this PC's internet connection and try again.`), { status: 502 }); }
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error(`Base44 refused the token (${res.status}). Copy a fresh one and try again.`), { status: 400 });
    if (!res.ok) throw Object.assign(new Error(`Base44 ${entity}: ${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`), { status: 502 });
    const page = await res.json();
    const rows = Array.isArray(page) ? page : page.items || page.data || [];
    if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))) throw Object.assign(new Error(`Invalid ${entity} response from Base44`), { status: 502 });
    out.push(...rows);
    progress?.(entity, out.length);
    if (rows.length < 500) return out;
  }
  throw Object.assign(new Error("Base44 import exceeded the one-million-record safety limit"), { status: 502 });
}

// Returns { counts: {Entity: n}, users: [{email, password, role}] }.
export async function importFromBase44({ store, auth, token, appId = BASE44_APP_ID, base = "https://app.base44.com", withUsers = false, progress }) {
  token = String(token || "").trim().replace(/^"|"$/g, "");
  if (!token) throw Object.assign(new Error("Paste your Base44 token first."), { status: 400 });
  base = String(base || "https://app.base44.com").replace(/\/$/, "");
  // Fetch everything first, so a failure part-way leaves the local data untouched.
  const data = {};
  for (const e of ENTITIES) data[e] = await fetchAll({ base, appId, token, entity: e, progress });
  const b44users = withUsers ? await fetchAll({ base, appId, token, entity: "User", progress }) : [];
  return store.tx(() => {
    const counts = {};
    const issues = [];
    for (const e of ENTITIES) { store.importMany(e, data[e], issues); counts[e] = data[e].length; }
    const users = [];
    for (const u of b44users) {
      if (!u.email || auth.getUserByEmail(u.email)) continue;
      const password = randomBytes(6).toString("base64url") + "!1";
      const role = u.role === "admin" ? "admin" : "user";
      auth.createUser({ email: u.email, full_name: u.full_name || "", role, password });
      users.push({ email: u.email, password, role });
    }
    return { counts, users, cleanup: summarizeIssues(issues) };
  });
}
