// Local sign-in: email + password, scrypt hashes, cookie sessions.
import { scryptSync, randomBytes, timingSafeEqual } from "node:crypto";
import { newId, nowIso } from "./db.js";

const SESSION_DAYS = 14;
export const COOKIE = "ai_session";

export function hashPassword(pw) {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function checkPassword(pw, stored) {
  const [kind, saltHex, hashHex] = String(stored || "").split("$");
  if (kind !== "scrypt" || !saltHex || !hashHex) return false;
  const want = Buffer.from(hashHex, "hex");
  const got = scryptSync(pw, Buffer.from(saltHex, "hex"), want.length);
  return timingSafeEqual(want, got);
}

export const publicUser = (u) => u && ({
  id: u.id, email: u.email, full_name: u.full_name, role: u.role,
  ui_skin: u.ui_skin, ui_theme: u.ui_theme, created_date: u.created_date, updated_date: u.updated_date,
});

export function makeAuth(db) {
  const q = {
    count: db.prepare("SELECT COUNT(*) AS n FROM users"),
    byEmail: db.prepare("SELECT * FROM users WHERE email = ?"),
    byId: db.prepare("SELECT * FROM users WHERE id = ?"),
    list: db.prepare("SELECT * FROM users ORDER BY full_name, email"),
    insert: db.prepare("INSERT INTO users (id, email, full_name, role, password_hash, created_date, updated_date) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    del: db.prepare("DELETE FROM users WHERE id = ?"),
    admins: db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'"),
    sessIns: db.prepare("INSERT INTO sessions (token, user_id, expires) VALUES (?, ?, ?)"),
    sessGet: db.prepare("SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?"),
    sessDel: db.prepare("DELETE FROM sessions WHERE token = ?"),
    sessDelUser: db.prepare("DELETE FROM sessions WHERE user_id = ?"),
    sessPurge: db.prepare("DELETE FROM sessions WHERE expires <= ?"),
  };

  const validEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e || "");

  function createUser({ email, full_name, role, password }) {
    email = String(email || "").trim().toLowerCase();
    if (!validEmail(email)) throw Object.assign(new Error("Enter a valid email address"), { status: 400 });
    if (String(password || "").length < 8) throw Object.assign(new Error("Password must be at least 8 characters"), { status: 400 });
    if (q.byEmail.get(email)) throw Object.assign(new Error("A user with that email already exists"), { status: 409 });
    const t = nowIso(), id = newId();
    if (role !== undefined && !["admin", "user", "viewer"].includes(role)) throw Object.assign(new Error("Invalid role"), { status: 400 });
    q.insert.run(id, email, String(full_name || "").trim(), role || "user", hashPassword(password), t, t);
    return q.byId.get(id);
  }

  function updateUser(id, data) {
    const cur = q.byId.get(id);
    if (!cur) return null;
    const sets = [], vals = [];
    const put = (col, v) => { sets.push(`${col} = ?`); vals.push(v); };
    if (data.full_name !== undefined) put("full_name", String(data.full_name).trim());
    if (data.role !== undefined) {
      if (!["admin", "user", "viewer"].includes(data.role)) throw Object.assign(new Error("Invalid role"), { status: 400 });
      const role = data.role;
      if (cur.role === "admin" && role !== "admin" && q.admins.get().n <= 1) throw Object.assign(new Error("Keep at least one admin"), { status: 400 });
      put("role", role);
    }
    if (data.ui_skin !== undefined && ["A", "B", "C", ""].includes(data.ui_skin)) put("ui_skin", data.ui_skin);
    if (data.ui_theme !== undefined && ["auto", "light", "dark", ""].includes(data.ui_theme)) put("ui_theme", data.ui_theme);
    if (data.password !== undefined) {
      if (String(data.password).length < 8) throw Object.assign(new Error("Password must be at least 8 characters"), { status: 400 });
      put("password_hash", hashPassword(String(data.password)));
      q.sessDelUser.run(id);
    }
    if (!sets.length) return cur;
    put("updated_date", nowIso());
    db.prepare(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
    return q.byId.get(id);
  }

  function deleteUser(id) {
    const cur = q.byId.get(id);
    if (!cur) return false;
    if (cur.role === "admin" && q.admins.get().n <= 1) throw Object.assign(new Error("Keep at least one admin"), { status: 400 });
    q.del.run(id);
    return true;
  }

  return {
    hasUsers: () => q.count.get().n > 0,
    createUser,
    updateUser,
    deleteUser,
    listUsers: () => q.list.all(),
    getUser: (id) => q.byId.get(id),
    getUserByEmail: (email) => q.byEmail.get(String(email || "").trim().toLowerCase()),
    login(email, password) {
      const u = q.byEmail.get(String(email || "").trim().toLowerCase());
      // Hash anyway on a miss so timing doesn't reveal which emails exist.
      const ok = u ? checkPassword(String(password || ""), u.password_hash) : (checkPassword("x", "scrypt$00$00"), false);
      if (!ok) return null;
      const token = randomBytes(32).toString("hex");
      const expires = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
      q.sessPurge.run(nowIso());
      q.sessIns.run(token, u.id, expires);
      return { token, user: u, maxAge: SESSION_DAYS * 86400 };
    },
    userForToken: (token) => (token ? q.sessGet.get(token, nowIso()) || null : null),
    logout: (token) => token && q.sessDel.run(token),
  };
}
