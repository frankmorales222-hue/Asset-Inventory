import { sendMail } from "./mail.js";

const running = new WeakMap();
export async function runStockAlerts(options) {
  if (running.has(options.store)) return running.get(options.store);
  const result = check(options);
  running.set(options.store, result);
  try { return await result; } finally { running.delete(options.store); }
}

async function check({ store, send = sendMail }) {
  const settings = store.find("AppSettings", { query: { key: "main" }, sort: "-updated_date", limit: 1 })[0] || {};
  const assets = store.all("Asset");
  const users = new Set(assets.filter((a) => a.status === "Allocated" && (a.person_email || a.person_name))
    .map((a) => a.person_email ? a.person_email.toLowerCase() : "n:" + a.person_name.toLowerCase())).size;
  const perUser = settings.per_user || { Laptop: 1, "Docking Station": 1, Headset: 1, Monitor: 2 };
  const types = new Set([...(settings.types || []), ...assets.map((a) => a.type), ...Object.keys(settings.targets || {}), ...Object.keys(perUser)]);
  const recipients = [...new Set((settings.alert_emails || []).filter((e) => typeof e === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)).map((e) => e.toLowerCase()))];
  let sent = 0;
  const failed = [];
  for (const type of types) {
    if (!type) continue;
    const override = settings.targets?.[type] || {};
    const target = override.target ?? Math.ceil(users * (settings.buffer_pct ?? 10) / 100 * (perUser[type] || 0));
    const alertAt = override.alert ?? Math.floor(target * (100 - (settings.alert_pct ?? 50)) / 100);
    const stock = assets.filter((a) => a.type === type && a.status === "In Stock").length;
    let record = store.find("StockAlert", { query: { type }, sort: "-created_date", limit: 1 })[0];
    if (!(target > 0) || stock > alertAt) {
      if (record?.active) store.update("StockAlert", record.id, { active: false, delivered_to: {}, notified_at: null, last_error: null, cleared_at: new Date().toISOString() });
      continue;
    }
    const data = { active: true, type, in_stock: stock, target, alert_at: alertAt };
    if (!record) record = store.create("StockAlert", { ...data, triggered_at: new Date().toISOString() });
    else record = store.update("StockAlert", record.id, data);
    if (record.notified_at) continue;
    const delivered = { ...(record.delivered_to || {}) };
    for (const to of recipients) {
      if (delivered[to]) continue;
      try {
        await send({ to, subject: `Asset Inventory: reorder ${type.toLowerCase()} (${stock} left)`, body: `${type}: ${stock} in stock.\nAlert level: ${alertAt}\nTarget: ${target}\nOrder about ${Math.max(0, target - stock)} to restore the target.` });
        delivered[to] = new Date().toISOString();
        store.update("StockAlert", record.id, { delivered_to: delivered, last_error: null });
        sent++;
      } catch (error) {
        const message = String(error.message || error);
        store.update("StockAlert", record.id, { last_error: message });
        failed.push({ type, to, error: message });
      }
    }
    if (recipients.length && recipients.every((to) => delivered[to])) store.update("StockAlert", record.id, { notified_at: new Date().toISOString(), last_error: null });
  }
  return { sent, failed };
}
