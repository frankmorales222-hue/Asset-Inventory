// Starts the local Asset Inventory server.
//
// Settings (environment or .env):
//   PORT (default 5180)  HOST (default 127.0.0.1; use 0.0.0.0 to share on your network)
//   DB_FILE (default ./data/inventory.db)  PUBLIC_URL (link used in reminder emails)
//
// Options used by the Windows app:
//   --data-dir <folder>  keep the data file, .env, log and pid file in this folder
//   --open               open the app in the browser once it is running
//                        (if it is already running, just open the browser)
//   --stop               stop the copy that is running for this data folder
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const argVal = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = argVal("--data-dir") ? path.resolve(argVal("--data-dir")) : null;
const pidFile = dataDir ? path.join(dataDir, "server.pid") : null;

if (dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const envFile = path.join(dataDir, ".env");
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  // Running without a console window: keep a log next to the data.
  const logFile = path.join(dataDir, "server.log");
  try { if (fs.statSync(logFile).size > 5e6) fs.renameSync(logFile, logFile + ".old"); } catch { /* no log yet */ }
  const write = (level) => (...a) => fs.appendFileSync(logFile, `${new Date().toISOString()} ${level} ${a.map((x) => (x instanceof Error ? x.stack : typeof x === "string" ? x : JSON.stringify(x))).join(" ")}\n`);
  console.log = write("info"); console.error = write("error");
}

if (argv.includes("--stop")) {
  try {
    const pid = +fs.readFileSync(pidFile, "utf8");
    process.kill(pid);
    fs.rmSync(pidFile, { force: true });
    console.log(`Stopped (pid ${pid}).`);
  } catch { console.log("Asset Inventory wasn't running."); }
  process.exit(0);
}

const PORT = +(process.env.PORT || 5180);
const HOST = process.env.HOST || "127.0.0.1";
const DB_FILE = process.env.DB_FILE ? path.resolve(dataDir || root, process.env.DB_FILE) : path.join(dataDir || path.join(root, "data"), "inventory.db");
const localUrl = `http://localhost:${PORT}`;
const appUrl = process.env.PUBLIC_URL || localUrl;

function openBrowser() {
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", localUrl]] : process.platform === "darwin" ? ["open", [localUrl]] : ["xdg-open", [localUrl]];
  try { spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).on("error", () => {}).unref(); } catch { /* no browser */ }
}

process.on("uncaughtException", (e) => { console.error("Unexpected error:", e); });

const { openDb, makeStore } = await import("./db.js");
const { makeAuth } = await import("./auth.js");
const { createServer } = await import("./app.js");
const { mailEnabled, mailProvider, mailProblem } = await import("./mail.js");
const { runReminders, scheduleReminders } = await import("./reminders.js");
const { makeBackups } = await import("./backups.js");
const { runStockAlerts } = await import("./stock-alerts.js");

let db;
try { db = openDb(DB_FILE); }
catch (e) { console.error(`Couldn't open the data file ${DB_FILE}:`, e); process.exit(1); }
const store = makeStore(db);
const auth = makeAuth(db);
const backups = makeBackups(db, path.join(path.dirname(DB_FILE), "backups"));
const app = createServer({ store, auth, backups, distDir: path.join(root, "dist"), appUrl, secureCookies: appUrl.startsWith("https:") });
if (!["127.0.0.1", "localhost", "::1"].includes(HOST) && !appUrl.startsWith("https:")) {
  console.error("WARNING: Network access is enabled without HTTPS. Configure an HTTPS reverse proxy and PUBLIC_URL before sharing sensitive inventory.");
}
const backupNow = () => { try { console.log("[backup]", JSON.stringify(backups.create())); } catch (e) { console.error("[backup] failed:", e); } };
backupNow();
const backupTimer = setInterval(backupNow, 24 * 60 * 60 * 1000);
backupTimer.unref();

app.on("error", async (e) => {
  if (e.code === "EADDRINUSE") {
    // Already running? Then just bring it up in the browser.
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/status`);
      const j = await r.json();
      if (r.ok && "setup" in j) { console.log(`Asset Inventory is already running at ${localUrl}.`); if (argv.includes("--open")) openBrowser(); process.exit(0); }
    } catch { /* something else owns the port */ }
    console.error(`Port ${PORT} is used by another program. Set a different PORT in ${dataDir ? path.join(dataDir, ".env") : ".env"}.`);
    process.exit(1);
  }
  console.error(e); process.exit(1);
});

app.listen(PORT, HOST, () => {
  if (pidFile) fs.writeFileSync(pidFile, String(process.pid));
  console.log(`Asset Inventory is running at ${localUrl}${HOST === "0.0.0.0" ? " (shared on the network)" : ""}`);
  console.log(`Data file: ${DB_FILE}`);
  if (!auth.hasUsers()) console.log("First run: open the page to create the admin account.");
  if (mailEnabled()) {
    scheduleReminders(() => runReminders({ store, auth, appUrl }));
    const stockCheck = () => runStockAlerts({ store }).then((result) => {
      if (result.sent || result.failed.length) console.log("[stock-alerts]", JSON.stringify(result));
    }).catch((error) => console.error("[stock-alerts] failed:", error));
    stockCheck();
    const stockTimer = setInterval(stockCheck, 60000);
    stockTimer.unref();
    const how = mailProvider() === "graph" ? `Microsoft 365, from ${process.env.GRAPH_SENDER || "?"}` : `SMTP via ${process.env.SMTP_HOST}`;
    console.log(`Email is on (${how}); shipping/recovery reminders run daily at ${process.env.REMINDER_TIME || "08:07"}.`);
    if (mailProblem()) console.error(`Email settings are incomplete: ${mailProblem()}.`);
  } else console.log("Email is off (set up Microsoft 365 or SMTP in .env to send alerts and reminders).");
  if (argv.includes("--open")) openBrowser();
});

const stop = () => app.close(() => { db.close(); if (pidFile) fs.rmSync(pidFile, { force: true }); process.exit(0); });
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
