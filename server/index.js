// Starts the local Asset Inventory server.
//   PORT (default 5180)  HOST (default 127.0.0.1; use 0.0.0.0 to share on your network)
//   DB_FILE (default ./data/inventory.db)  PUBLIC_URL (link used in reminder emails)
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, makeStore } from "./db.js";
import { makeAuth } from "./auth.js";
import { createServer } from "./app.js";
import { mailEnabled } from "./mail.js";
import { runReminders, scheduleReminders } from "./reminders.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = +(process.env.PORT || 5180);
const HOST = process.env.HOST || "127.0.0.1";
const DB_FILE = path.resolve(root, process.env.DB_FILE || "data/inventory.db");
const appUrl = process.env.PUBLIC_URL || `http://localhost:${PORT}`;

const db = openDb(DB_FILE);
const store = makeStore(db);
const auth = makeAuth(db);
const server = createServer({ store, auth, distDir: path.join(root, "dist"), appUrl, secureCookies: appUrl.startsWith("https:") });

server.listen(PORT, HOST, () => {
  console.log(`Asset Inventory is running at http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
  console.log(`Data file: ${DB_FILE}`);
  if (!auth.hasUsers()) console.log("First run: open the page to create the admin account.");
  if (mailEnabled()) {
    scheduleReminders(() => runReminders({ store, auth, appUrl }));
    console.log(`Email is on; shipping/recovery reminders run daily at ${process.env.REMINDER_TIME || "08:07"}.`);
  } else console.log("Email is off (set SMTP_HOST in .env to send alerts and reminders).");
});

const stop = () => server.close(() => { db.close(); process.exit(0); });
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
