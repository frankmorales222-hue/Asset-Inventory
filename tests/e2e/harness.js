// Starts the real server (built web app + a fresh data folder) and a headless browser.
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.on("error", reject);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

async function waitFor(fn, what, ms = 15000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${what}${last ? ": " + last.message : ""}`);
}

export async function startApp() {
  if (!fs.existsSync(path.join(root, "dist", "index.html"))) throw new Error("Run `npm run build` before the browser tests");
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "asset-e2e-"));
  const port = await freePort();
  fs.writeFileSync(path.join(dataDir, ".env"), `PORT=${port}\nHOST=127.0.0.1\n`);
  const proc = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "server/index.js", "--data-dir", dataDir], { cwd: root, stdio: "ignore" });
  const base = `http://127.0.0.1:${port}`;
  await waitFor(async () => (await fetch(base + "/api/status")).ok, "the server to start");
  const browser = await chromium.launch();
  const errors = [];
  const stop = async () => {
    await browser.close().catch(() => {});
    proc.kill();
    await new Promise((r) => (proc.exitCode !== null ? r() : proc.once("exit", r)));
    fs.rmSync(dataDir, { recursive: true, force: true });
  };
  async function newPage() {
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
    const page = await context.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    return page;
  }
  // Writes records straight into the data file, the way older versions stored them: legacy
  // values such as 8.17.26 or n\a are kept as they are (new input is cleaned or refused).
  async function seedLegacy(entity, list) {
    const { openDb } = await import("../../server/db.js");
    const db = openDb(path.join(dataDir, "inventory.db"));
    try {
      db.exec("PRAGMA busy_timeout = 5000");
      const insert = db.prepare("INSERT INTO records (entity, id, data) VALUES (?, ?, ?)");
      const now = new Date().toISOString();
      for (const r of list) insert.run(entity, r.id, JSON.stringify({ created_date: now, updated_date: now, _version: 1, ...r }));
    } finally { db.close(); }
  }
  return { base, dataDir, errors, newPage, stop, waitFor, seedLegacy };
}

// Calls the API from inside the page, so it uses that page's sign-in.
export function api(page) {
  return (url, { method = "GET", body } = {}) => page.evaluate(async ({ url, method, body }) => {
    const r = await fetch("/api" + url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const t = await r.text();
    return { status: r.status, data: t ? JSON.parse(t) : null };
  }, { url, method, body });
}

export { waitFor };
