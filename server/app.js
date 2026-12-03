// HTTP API + static file server for the local Asset Inventory.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { ENTITIES } from "./db.js";
import { COOKIE, publicUser } from "./auth.js";
import { sendMail, mailEnabled } from "./mail.js";
import { runReminders } from "./reminders.js";
import { importFromBase44 } from "./importer.js";

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".woff2": "font/woff2", ".map": "application/json",
};

// Who may do what (mirrors the Base44 row-level rules this app had).
const ADMIN_ONLY = {
  Asset: ["delete"], Person: ["delete"], StockAlert: ["delete"],
  AssetEvent: ["update", "delete"], AppSettings: ["create", "update", "delete"],
};

const fail = (status, message) => Object.assign(new Error(message), { status });

function readBody(req, limit = 25 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > limit) { reject(fail(413, "Request too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); } catch { reject(fail(400, "Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

const cookies = (req) => Object.fromEntries((req.headers.cookie || "").split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf("="); return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; }));

function send(res, status, body, headers = {}) {
  const json = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(json);
}

export function createServer({ store, auth, distDir, appUrl, secureCookies = false }) {
  const cookieAttrs = `Path=/; HttpOnly; SameSite=Lax${secureCookies ? "; Secure" : ""}`;

  async function api(req, res, url) {
    const parts = url.pathname.split("/").filter(Boolean).slice(1); // drop "api"
    const method = req.method;
    // Simple CSRF guard: state-changing calls must be JSON (forms can't send that cross-site).
    if (method !== "GET" && method !== "HEAD" && !(req.headers["content-type"] || "").startsWith("application/json")) throw fail(415, "Send JSON");

    // ---- no sign-in needed ----
    if (parts[0] === "status" && method === "GET") return send(res, 200, { setup: !auth.hasUsers(), email: mailEnabled() });
    if (parts[0] === "setup" && method === "POST") {
      if (auth.hasUsers()) throw fail(409, "Already set up");
      const b = await readBody(req);
      auth.createUser({ ...b, role: "admin" });
      const s = auth.login(b.email, b.password);
      return send(res, 200, publicUser(s.user), { "Set-Cookie": `${COOKIE}=${s.token}; Max-Age=${s.maxAge}; ${cookieAttrs}` });
    }
    if (parts[0] === "login" && method === "POST") {
      const b = await readBody(req);
      const s = auth.login(b.email, b.password);
      if (!s) throw fail(401, "Wrong email or password");
      return send(res, 200, publicUser(s.user), { "Set-Cookie": `${COOKIE}=${s.token}; Max-Age=${s.maxAge}; ${cookieAttrs}` });
    }
    if (parts[0] === "logout" && method === "POST") {
      auth.logout(cookies(req)[COOKIE]);
      return send(res, 200, { ok: true }, { "Set-Cookie": `${COOKIE}=; Max-Age=0; ${cookieAttrs}` });
    }

    // ---- signed in from here on ----
    const user = auth.userForToken(cookies(req)[COOKIE]);
    if (!user) throw fail(401, "Sign in first");
    const isAdmin = user.role === "admin";

    if (parts[0] === "me") {
      if (method === "GET") return send(res, 200, publicUser(user));
      if (method === "PUT") {
        const b = await readBody(req);
        const patch = { ui_skin: b.ui_skin, ui_theme: b.ui_theme, full_name: b.full_name };
        if (b.password !== undefined) {
          const { checkPassword } = await import("./auth.js");
          if (!checkPassword(String(b.current_password || ""), user.password_hash)) throw fail(400, "Current password is wrong");
          patch.password = b.password;
        }
        return send(res, 200, publicUser(auth.updateUser(user.id, patch)));
      }
    }

    // App users (the Settings page reads this list; admins manage it on /users.html).
    if (parts[0] === "users") {
      if (method === "GET" && !parts[1]) return send(res, 200, auth.listUsers().map(publicUser));
      if (!isAdmin) throw fail(403, "Admins only");
      if (method === "POST" && !parts[1]) return send(res, 201, publicUser(auth.createUser(await readBody(req))));
      if (parts[1] && method === "PUT") { const u = auth.updateUser(parts[1], await readBody(req)); if (!u) throw fail(404, "No such user"); return send(res, 200, publicUser(u)); }
      if (parts[1] && method === "DELETE") { if (parts[1] === user.id) throw fail(400, "You can't delete yourself"); if (!auth.deleteUser(parts[1])) throw fail(404, "No such user"); return send(res, 200, { ok: true }); }
    }

    if (parts[0] === "email" && method === "POST") {
      const b = await readBody(req);
      if (!b.to || !b.subject) throw fail(400, "to and subject are required");
      await sendMail(b);
      return send(res, 200, { ok: true });
    }

    if (parts[0] === "reminders" && method === "POST") {
      if (!isAdmin) throw fail(403, "Admins only");
      const b = await readBody(req);
      return send(res, 200, await runReminders({ store, auth, appUrl, dryRun: b.dry_run === true }));
    }

    if (parts[0] === "import-base44" && method === "POST") {
      if (!isAdmin) throw fail(403, "Admins only");
      const b = await readBody(req);
      return send(res, 200, await importFromBase44({ store, auth, token: b.token, base: b.base || undefined, withUsers: b.users === true }));
    }

    if (parts[0] === "entities") {
      const entity = parts[1], id = parts[2];
      if (!ENTITIES.includes(entity)) throw fail(404, "Unknown entity");
      const op = method === "GET" ? "read" : method === "POST" ? "create" : method === "PUT" ? "update" : method === "DELETE" ? "delete" : "";
      if (!op) throw fail(405, "Method not allowed");
      if ((ADMIN_ONLY[entity] || []).includes(op) && !isAdmin) throw fail(403, "Admins only");

      if (method === "GET") {
        if (id) { const r = store.get(entity, id); if (!r) throw fail(404, "Not found"); return send(res, 200, r); }
        const p = url.searchParams;
        let query;
        if (p.get("q")) { try { query = JSON.parse(p.get("q")); } catch { throw fail(400, "Bad filter"); } }
        return send(res, 200, store.find(entity, { query, sort: p.get("sort") || undefined, limit: p.get("limit") ?? undefined, skip: p.get("skip") ?? undefined }));
      }
      if (method === "POST") {
        const b = await readBody(req);
        if (Array.isArray(b)) return send(res, 201, store.bulkCreate(entity, b, user));
        return send(res, 201, store.create(entity, b, user));
      }
      if (method === "PUT") {
        if (!id) throw fail(400, "Missing id");
        const r = store.update(entity, id, await readBody(req));
        if (!r) throw fail(404, "Not found");
        return send(res, 200, r);
      }
      if (method === "DELETE") {
        if (!id) throw fail(400, "Missing id");
        if (!store.remove(entity, id)) throw fail(404, "Not found");
        return send(res, 200, { ok: true });
      }
    }
    throw fail(404, "Not found");
  }

  function serveStatic(req, res, url) {
    if (!distDir || !fs.existsSync(distDir)) {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("The web app isn't built yet. Run: npm run build");
    }
    let rel = decodeURIComponent(url.pathname);
    let file = path.normalize(path.join(distDir, rel));
    if (!file.startsWith(path.normalize(distDir + path.sep)) && file !== path.normalize(distDir)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      const html = path.join(file, "index.html");
      file = fs.existsSync(html) ? html : path.join(distDir, "index.html");
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": rel.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "same-origin",
    });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://local");
    try {
      if (url.pathname === "/api" || url.pathname.startsWith("/api/")) await api(req, res, url);
      else if (req.method === "GET" || req.method === "HEAD") serveStatic(req, res, url);
      else send(res, 405, { error: "Method not allowed" });
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      if (!res.headersSent) send(res, status, { error: status >= 500 && !e.status ? "Server error" : e.message });
      else res.end();
    }
  });
}
