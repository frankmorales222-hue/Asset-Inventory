// HTTP API + static file server for the local Asset Inventory.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { ENTITIES } from "./db.js";
import { COOKIE, publicUser } from "./auth.js";
import { sendMail, mailEnabled, mailProvider, mailProblem } from "./mail.js";
import { runReminders } from "./reminders.js";
import { importFromBase44 } from "./importer.js";
import { runStockAlerts } from "./stock-alerts.js";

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

export function createServer({ store, auth, distDir, appUrl, secureCookies = false, backups, loginLimit = 10, loginWindowMs = 15 * 60 * 1000 }) {
  const cookieAttrs = `Path=/; HttpOnly; SameSite=Lax${secureCookies ? "; Secure" : ""}`;
  const attempts = new Map();

  async function api(req, res, url) {
    const parts = url.pathname.split("/").filter(Boolean).slice(1); // drop "api"
    const method = req.method;
    // Simple CSRF guard: state-changing calls must be JSON (forms can't send that cross-site).
    if (method !== "GET" && method !== "HEAD" && !(req.headers["content-type"] || "").startsWith("application/json")) throw fail(415, "Send JSON");

    // ---- no sign-in needed ----
    if (parts[0] === "status" && method === "GET") return send(res, 200, { setup: !auth.hasUsers(), email: mailEnabled(), email_provider: mailProvider() || null });
    if (parts[0] === "setup" && method === "POST") {
      if (auth.hasUsers()) throw fail(409, "Already set up");
      const b = await readBody(req);
      // Recheck after awaiting the body: another setup request may have completed.
      if (auth.hasUsers()) throw fail(409, "Already set up");
      auth.createUser({ ...b, role: "admin" });
      const s = auth.login(b.email, b.password);
      return send(res, 200, publicUser(s.user), { "Set-Cookie": `${COOKIE}=${s.token}; Max-Age=${s.maxAge}; ${cookieAttrs}` });
    }
    if (parts[0] === "login" && method === "POST") {
      // Failed attempts are limited per account (loginLimit) and, much more loosely, per
      // network address (loginLimit x 10). Behind Docker or a reverse proxy every user shares
      // one address, so a per-address limit alone would let one person lock everyone out.
      const b = await readBody(req, 16 * 1024);
      const now = Date.now();
      for (const [k, value] of attempts) if (value.until <= now) attempts.delete(k);
      const keys = [[`email:${String(b.email || "").trim().toLowerCase()}`, loginLimit], [`ip:${req.socket.remoteAddress}`, loginLimit * 10]];
      if (keys.some(([k, limit]) => (attempts.get(k)?.count || 0) >= limit)) throw fail(429, "Too many sign-in attempts. Try again later.");
      const s = auth.login(b.email, b.password);
      if (!s) {
        for (const [k] of keys) { const a = attempts.get(k) || { count: 0, until: now + loginWindowMs }; a.count++; attempts.set(k, a); }
        throw fail(401, "Wrong email or password");
      }
      attempts.delete(keys[0][0]);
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
    if (user.role === "viewer" && method !== "GET" && parts[0] !== "me") throw fail(403, "Viewers have read-only access");
    if (parts[0] === "stock-alerts" && method === "POST") return send(res, 200, await runStockAlerts({ store }));

    if (parts[0] === "backups") {
      if (!isAdmin) throw fail(403, "Admins only");
      if (!backups) throw fail(503, "Backups are not configured");
      if (method === "GET") return send(res, 200, backups.status());
      if (method === "POST") return send(res, 201, backups.create());
    }

    if (parts[0] === "import-excel" && method === "POST") {
      if (!isAdmin) throw fail(403, "Admins only");
      const b = await readBody(req);
      if (b.confirm_replace !== true) throw fail(400, "Confirm inventory replacement");
      if (!backups) throw fail(503, "Configure backups before replacing inventory");
      const backup = backups.create();
      return send(res, 200, { ...store.replaceInventory(b, user), backup });
    }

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

    // Settings › "Send test email": a fixed message to the admin's own address, so the app
    // can't be used to send arbitrary email.
    if (parts[0] === "email" && parts[1] === "test" && method === "POST") {
      if (!isAdmin) throw fail(403, "Admins only");
      const problem = mailProblem();
      if (problem) throw fail(503, problem);
      const how = mailProvider() === "graph" ? `Microsoft 365 (from ${process.env.GRAPH_SENDER})` : `SMTP (${process.env.SMTP_HOST})`;
      await sendMail({ to: user.email, from_name: "Asset Inventory", subject: "Asset Inventory: test email",
        body: `This is a test from Asset Inventory, sent through ${how}.\n\nIf you got it, stock alerts and shipping/recovery reminders will reach you too.` });
      return send(res, 200, { ok: true, to: user.email, provider: mailProvider() });
    }

    if (parts[0] === "reminders" && method === "POST") {
      if (!isAdmin) throw fail(403, "Admins only");
      const b = await readBody(req);
      return send(res, 200, await runReminders({ store, auth, appUrl, dryRun: b.dry_run === true }));
    }

    if (parts[0] === "import-base44" && method === "POST") {
      if (!isAdmin) throw fail(403, "Admins only");
      const b = await readBody(req);
      let source;
      try { source = new URL(b.base || "https://app.base44.com"); } catch { throw fail(400, "Invalid Base44 URL"); }
      if (source.protocol !== "https:" || source.username || source.password || source.port ||
          !(source.hostname === "app.base44.com" || source.hostname.endsWith(".base44.app"))) throw fail(400, "Use an HTTPS Base44 app URL");
      if (!backups) throw fail(503, "Configure backups before importing");
      backups.create();
      return send(res, 200, await importFromBase44({ store, auth, token: b.token, base: b.base || undefined, withUsers: b.users === true }));
    }

    // Several device changes and their history entries, saved together: all of them or none.
    // Used for group actions (offboarding, assigning a laptop with its monitors, bulk edits).
    if (parts[0] === "batch" && method === "POST") {
      const b = await readBody(req);
      const updates = b?.updates ?? [], events = b?.events ?? [];
      if (!Array.isArray(updates) || !Array.isArray(events)) throw fail(400, "updates and events must be lists");
      if (updates.length + events.length === 0) throw fail(400, "Nothing to save");
      if (updates.length > 5000 || events.length > 5000) throw fail(413, "Too many changes in one batch");
      const seen = new Set();
      for (const u of updates) {
        if (!u || typeof u.id !== "string" || !u.data || typeof u.data !== "object") throw fail(400, "Each update needs an id and data");
        if (!Number.isSafeInteger(u.data._expected_version)) throw fail(428, "Reload the devices and include their versions before saving");
        if (seen.has(u.id)) throw fail(400, "A device appears twice in one batch"); seen.add(u.id);
      }
      const result = store.tx(() => ({
        assets: updates.map((u) => {
          let r;
          try { r = store.audited("Asset", "update", u.id, u.data, user); }
          catch (e) { const a = store.get("Asset", u.id); if (a) e.message = `${a.tag || a.serial || "A device"}: ${e.message}`; throw e; }
          if (!r) throw fail(404, "A device in this change no longer exists. Reload and try again.");
          return r;
        }),
        events: events.map((e) => store.audited("AssetEvent", "create", null, e, user)),
      }));
      return send(res, 200, result);
    }

    if (parts[0] === "entities") {
      const entity = parts[1], id = parts[2];
      if (!ENTITIES.includes(entity)) throw fail(404, "Unknown entity");
      const op = method === "GET" ? "read" : method === "POST" ? "create" : method === "PUT" ? "update" : method === "DELETE" ? "delete" : "";
      if (!op) throw fail(405, "Method not allowed");
      if (entity === "AssetEvent" && (op === "update" || op === "delete")) throw fail(403, "Audit history is append-only");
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
        if (Array.isArray(b)) return send(res, 201, store.tx(() => b.map((record) => store.audited(entity, "create", null, record, user))));
        return send(res, 201, store.audited(entity, "create", null, b, user));
      }
      if (method === "PUT") {
        if (!id) throw fail(400, "Missing id");
        const data = await readBody(req);
        if (entity === "Asset" && !Number.isSafeInteger(data?._expected_version)) throw fail(428, "Reload the asset and include its version before saving");
        const r = store.audited(entity, "update", id, data, user);
        if (!r) throw fail(404, "Not found");
        return send(res, 200, r);
      }
      if (method === "DELETE") {
        if (!id) throw fail(400, "Missing id");
        if (!store.audited(entity, "delete", id, null, user)) throw fail(404, "Not found");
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
