// Daily shipping / recovery reminders (port of the Base44 "trackingReminders" function).
// - the day before a shipment's expected delivery / a recovery's return due date
// - once the date has passed and it still isn't marked delivered / recovered
// Each reminder is sent once (Asset.reminded_due / reminded_late remember what was sent).
import { sendMail } from "./mail.js";

const ymd = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: process.env.TZ_REMINDERS || "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const addDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const fmt = (s) => { if (!s) return "—"; const [y, m, d] = s.split("-"); return `${+m}/${+d}/${y}`; };
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const trackUrl = (c, n) => { n = encodeURIComponent(n || ""); if (!n) return ""; if (c === "UPS") return `https://www.ups.com/track?tracknum=${n}`; if (c === "FedEx") return `https://www.fedex.com/fedextrack/?trknbr=${n}`; if (c === "USPS") return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`; return ""; };
const isEmail = (x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x || "");

const running = new WeakMap();
export async function runReminders(options) {
  if (options.dryRun) return deliverReminders(options);
  if (running.has(options.store)) return running.get(options.store);
  const result = deliverReminders(options);
  running.set(options.store, result);
  try { return await result; } finally { running.delete(options.store); }
}

async function deliverReminders({ store, auth, appUrl, dryRun = false, now = new Date(), send = sendMail }) {
  const today = ymd(now), tomorrow = addDays(today, 1);
  const settings = store.find("AppSettings", { query: { key: "main" }, sort: "-updated_date", limit: 1 })[0] || {};
  const fixed = (settings.ship_emails || []).filter(isEmail).map((x) => x.toLowerCase());
  const notifyAssigner = settings.ship_notify_assigner !== false;
  const userRows = auth.listUsers();
  const emailOf = (who) => {
    if (!who) return "";
    if (isEmail(who)) return who.toLowerCase();
    const w = who.trim().toLowerCase();
    const u = userRows.find((x) => (x.full_name || "").trim().toLowerCase() === w || (x.email || "").toLowerCase().split("@")[0] === w);
    return u && u.email ? u.email.toLowerCase() : "";
  };

  const ship = store.find("Asset", { query: { status: "Allocated", expected_delivery: { $gt: "" } }, sort: "created_date" }).filter((a) => !a.delivered_date);
  const back = store.find("Asset", { query: { status: "Unreturned", recovery_due: { $gt: "" } }, sort: "created_date" });

  const groups = new Map();
  for (const a of ship) {
    const k = "S|" + (a.tracking_number || `${a.ship_date || ""}-${a.expected_delivery}`) + "|" + (a.person_email || a.person_name || "");
    if (!groups.has(k)) groups.set(k, { kind: "ship", items: [], a, due: a.expected_delivery, trk: a.tracking_number || "", carrier: a.carrier || "" });
    groups.get(k).items.push(a);
  }
  for (const a of back) {
    const k = "R|" + (a.person_email || a.person_name || a.id);
    if (!groups.has(k)) groups.set(k, { kind: "back", items: [], a, due: a.recovery_due, trk: a.recovery_tracking || "", carrier: a.recovery_carrier || "" });
    const g = groups.get(k); g.items.push(a); if (a.recovery_due < g.due) g.due = a.recovery_due;
  }

  const todo = [];
  for (const g of groups.values()) {
    const which = g.due === tomorrow ? "due" : g.due < today ? "late" : "";
    if (!which) continue;
    const mark = `${g.kind}|${g.due}|${g.trk}`;
    const field = which === "due" ? "reminded_due" : "reminded_late";
    if (g.items.every((x) => x[field] === mark)) continue;
    const to = new Set(fixed);
    if (notifyAssigner) for (const x of g.items) { const e = emailOf(x.assigned_by); if (e) to.add(e); }
    todo.push({ ...g, which, mark, field, to });
  }
  if (!todo.length) return { today, sent: 0, reminders: 0 };

  // Nobody configured and no assigner found: fall back to the app's admins.
  const admins = userRows.filter((u) => u.role === "admin" && isEmail(u.email)).map((u) => u.email.toLowerCase());
  for (const t of todo) if (!t.to.size) admins.forEach((e) => t.to.add(e));
  const deliveryKey = (t, to) => `${t.field}|${t.mark}|${to}`;
  for (const t of todo) {
    for (const to of t.to) if (t.items.every((x) => x.reminder_deliveries?.[deliveryKey(t, to)])) t.to.delete(to);
  }

  const td = 'style="padding:6px 10px;border-bottom:1px solid #ddd"';
  const row = (t) => {
    const u = trackUrl(t.carrier, t.trk);
    const status = t.kind === "ship" ? (t.which === "due" ? "Arriving tomorrow" : "Late: not marked delivered") : (t.which === "due" ? "Return due tomorrow" : "Overdue: not recovered");
    const devices = t.items.map((x) => esc(x.tag || x.serial || x.type)).join(", ");
    return `<tr><td ${td}>${t.kind === "ship" ? "&rarr; Shipment" : "&larr; Recovery"}</td><td ${td}><b>${status}</b></td><td ${td}>${esc(t.a.person_name || t.a.person_email || "—")}<br><span style="color:#666">${esc(t.a.entity || "")}</span></td><td ${td}>${devices}</td><td ${td}>${esc(t.carrier)} ${t.trk ? (u ? `<a href="${u}">${esc(t.trk)}</a>` : esc(t.trk)) : (t.kind === "back" ? "no return tracking" : "")}</td><td ${td}>${fmt(t.due)}</td></tr>`;
  };

  const recipients = new Set(); todo.forEach((t) => t.to.forEach((e) => recipients.add(e)));
  const emails = [];
  for (const to of recipients) {
    const mine = todo.filter((t) => t.to.has(to)).sort((x, y) => (x.which === "late" ? 0 : 1) - (y.which === "late" ? 0 : 1) || x.due.localeCompare(y.due));
    const late = mine.filter((t) => t.which === "late").length, soon = mine.length - late;
    const subject = `Asset Inventory: ${[late ? `${late} late` : "", soon ? `${soon} due tomorrow` : ""].filter(Boolean).join(", ")} (shipments and recoveries)`;
    const body = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222"><p>These shipments and recoveries need attention today (${fmt(today)}):</p>
<table style="border-collapse:collapse;font-size:13px"><tr style="background:#f2f4f5;text-align:left"><th style="padding:6px 10px">Type</th><th style="padding:6px 10px">Status</th><th style="padding:6px 10px">Person</th><th style="padding:6px 10px">Devices</th><th style="padding:6px 10px">Carrier / tracking</th><th style="padding:6px 10px">Due</th></tr>${mine.map(row).join("")}</table>
<p>When it arrives, click <b>Mark delivered</b> or <b>Mark recovered</b> on the Overview, or update the dates in the device's Shipping / Recovery form.</p>
<p><a href="${esc(appUrl)}">Open Asset Inventory</a></p><p style="color:#888;font-size:12px">You get this because you assigned the shipment or are on the reminder list in Settings. Each reminder is sent once.</p></div>`;
    emails.push({ to, subject, body, count: mine.length });
  }

  if (dryRun) return { today, dry_run: true, reminders: todo.map((t) => ({ kind: t.kind, which: t.which, person: t.a.person_name, due: t.due, devices: t.items.length, to: [...t.to] })), emails: emails.map((e) => ({ to: e.to, subject: e.subject })) };

  let sent = 0; const failed = [];
  for (const e of emails) {
    try {
      await send({ to: e.to, subject: e.subject, body: e.body, from_name: "Asset Inventory" });
      store.tx(() => {
        for (const t of todo.filter((t) => t.to.has(e.to))) for (const x of t.items) {
          const current = store.get("Asset", x.id);
          if (!current) continue;
          const deliveries = { ...(current.reminder_deliveries || {}), [deliveryKey(t, e.to)]: now.toISOString() };
          store.update("Asset", x.id, { reminder_deliveries: deliveries });
        }
      });
      sent++;
    }
    catch (err) { failed.push({ to: e.to, error: String((err && err.message) || err) }); }
  }
  // Mark a whole group only once every pending recipient has succeeded.
  store.tx(() => {
    for (const t of todo) if (t.to.size && t.items.every((x) => {
      const current = store.get("Asset", x.id);
      return current && [...t.to].every((to) => current.reminder_deliveries?.[deliveryKey(t, to)]);
    })) for (const x of t.items) store.update("Asset", x.id, { [t.field]: t.mark });
  });
  return { today, reminders: todo.length, sent, failed };
}

export function nextReminderDelay(now = new Date(), time = process.env.REMINDER_TIME || "08:07", zone = process.env.TZ_REMINDERS || "America/New_York") {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error("REMINDER_TIME must be HH:MM");
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const first = Math.floor(now.getTime() / 60000) * 60000 + 60000;
  // Includes the next day if a DST jump skips the selected wall-clock time.
  for (let at = first; at <= first + 49 * 3600000; at += 60000) if (formatter.format(new Date(at)) === time) return at - now.getTime();
  throw new Error("Cannot schedule reminders");
}

// Calendar and schedule both use TZ_REMINDERS, regardless of the server's timezone.
export function scheduleReminders(run) {
  let timer;
  let retry;
  const execute = async () => {
    clearTimeout(retry);
    try {
      const result = await run();
      console.log("[reminders]", JSON.stringify(result));
      if (result.failed?.length) { retry = setTimeout(execute, 15 * 60000); retry.unref?.(); }
    } catch (e) {
      console.error("[reminders] failed:", e);
      retry = setTimeout(execute, 15 * 60000); retry.unref?.();
    }
  };
  const arm = () => { timer = setTimeout(async () => { await execute(); arm(); }, nextReminderDelay()); timer.unref?.(); };
  arm();
  return () => { clearTimeout(timer); clearTimeout(retry); };
}
