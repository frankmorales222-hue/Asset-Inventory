// Asset Inventory — the approved mockup, wired to live Base44 data.
// mount(root, { db, user, loadExcel }) renders the whole app into root.
import { parseWorkbook, buildWorkbook, mainKey, kidKey } from "./excel.js";
import { manageDialogs } from "./dialogs.js";
import { cleanupReport } from "./report.js";
import { GUIDE, PAGES, localAnswer, buildPrompt, RESPONSE_SCHEMA, SUGGESTED, OUT_OF_SCOPE } from "./help.js";

const SHELL = `<div class="app">
  <nav class="side" aria-label="Main menu">
    <div class="logo"><span class="lg-img"><img src="/infinx-logo.png" alt="Infinx"></span><span class="lt-a">Asset Inventory</span><span class="lt-b">Inventory</span></div>
    <span class="navlinks"><a href="#overview" class="o1"><span class="la">Overview</span><span class="lb">Board</span></a><a href="#projects" class="o6">Project totals</a><a href="#instock" class="o6">In stock</a><a href="#stock" class="o6">In stock assets</a><a href="#assets" class="o2">Assets</a><a href="#people" class="o3">People</a><a href="#scan" class="o4"><span class="la">Scan in / out</span><span class="lb">Scan</span></a>
    <div class="grp">Records</div><a href="#export" class="o5"><span class="la">Export to Excel</span><span class="lb">Export</span></a>
    <div class="grp">Admin</div><a href="#admin" class="o7">Settings</a><a href="#help" class="o7">Help</a></span>
    <input class="navsearch" id="bq" type="search" placeholder="⌕  Find a person, hostname or serial" aria-label="Find a person, hostname or serial">
    <span class="who" id="who"></span>
  </nav>
  <div class="main">
    <div class="bar"><input id="gq" type="search" placeholder="Search tag, serial, MAC, user, email or ticket…" aria-label="Search everything"><div class="seg" role="group" aria-label="Entity" id="seg"></div></div>
    <main class="content" id="view"><div class="loading">Loading your inventory…</div></main>
  </div>
</div>
<div id="layer"></div>`;

const DEFAULT_ENT = ["Infinx Inc", "Infinx Solutions", "Ni2", "MRA", "Glidian"];
const DEFAULT_TYPES = ["Laptop", "Desktop", "MacBook", "Monitor", "Docking Station", "Headset", "Printer"];
const DEFAULT_MIN = {};
const ST = ["In Stock", "Allocated", "Under Repair", "Lost", "Unreturned", "Disabled", "Decommissioned"];
const CODE0 = { Laptop: "LP", Desktop: "DP", MacBook: "MAC", Monitor: "MO", Headset: "HS", Printer: "PR", Camera: "CAM", "Docking Station": "DS" };
const COL = { "In Stock": ["--ok", "--ok-s"], "Allocated": ["--acc", "--acc-s"], "Under Repair": ["--warn", "--warn-s"], "Lost": ["--bad", "--bad-s"], "Unreturned": ["--orange", "--orange-s"], "Disabled": ["--vio", "--vio-s"], "Decommissioned": ["--gray", "--gray-s"] };
const ICON = { "Docking Station": '<path d="M4 14h16v5H4z M7 14V9h10v5 M9.5 11.5h5 M7 17h2"/>', _: '<path d="M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 4 8-4 M12 11v10"/>', Camera: '<path d="M4 8h3l2-2h6l2 2h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', Laptop: '<path d="M5 6h14v9H5z M3 17h18l-1.5 2h-15z"/>', Desktop: '<path d="M4 5h16v11H4z M9 20h6 M12 16v4"/>', MacBook: '<path d="M5 6h14v9H5z M2 17h20 M10 17v1h4v-1"/>', Monitor: '<path d="M3 4h18v12H3z M8 20h8 M12 16v4"/>', Headset: '<path d="M4 15v-3a8 8 0 0 1 16 0v3 M4 14h3v6H4z M17 14h3v6h-3z"/>', Printer: '<path d="M7 9V4h10v5 M5 9h14v7H5z M7 14h10v6H7z"/>' };
const ic = (t) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON[t] || ICON._}</svg>`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pill = (s) => `<span class="pill" style="color:var(${(COL[s] || COL.Decommissioned)[0]});background:var(${(COL[s] || COL.Decommissioned)[1]})">${esc(s)}</span>`;
const toDate = (s) => { if (!s) return null; if (s instanceof Date) return s; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return new Date(+m[1], +m[2] - 1, +m[3]); const d = new Date(s); return isNaN(d) ? null : d; };
const fmt = (d) => { d = toDate(d); return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""; };
const tm = (d) => { d = toDate(d); return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const SHARED = "Company stock"; // new stock added by count; gets the person's entity when assigned
const SAVE_FIELDS = ["tag", "serial", "type", "entity", "model", "status", "person_email", "person_name", "parent_tag", "parent_row", "monitor_slot", "since", "ticket", "form_status", "mac", "condition", "notes", "assigned_by", "carrier", "tracking_number", "ship_date", "expected_delivery", "delivered_date", "recovery_requested", "recovery_due", "recovery_method", "recovery_carrier", "recovery_tracking"];
// shipping: tracking links open the carrier's own tracking page
const CARRIERS = ["UPS", "FedEx", "USPS", "Other", "Hand delivered / pickup"];
const guessCarrier = (n) => (/^1Z/i.test(n) ? "UPS" : /^(94|93|92|95)\d{18,20}$/.test(n) ? "USPS" : /^\d{12}$|^\d{15}$/.test(n) ? "FedEx" : "");
const trackUrl = (c, n) => { n = encodeURIComponent(n || ""); if (!n) return ""; if (c === "UPS") return `https://www.ups.com/track?tracknum=${n}`; if (c === "FedEx") return `https://www.fedex.com/fedextrack/?trknbr=${n}`; if (c === "USPS") return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`; return ""; };
const CLEAR_REC = { recovery_requested: "", recovery_due: "", recovery_method: "", recovery_carrier: "", recovery_tracking: "" };
const REC_METHODS = ["Prepaid return label", "Recovery box shipped", "Drop-off at office", "Courier pickup", "Other"];
const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const CLEAR_ASSIGN = { person_email: "", person_name: "", since: "", ticket: "", form_status: "", assigned_by: "", carrier: "", tracking_number: "", ship_date: "", expected_delivery: "", delivered_date: "", ...CLEAR_REC };

// Database audit records (one per saved change) are kept for audits but not shown in the
// activity feed or device history, where the descriptive entries already cover each change.
const AUDIT_ACTIONS = ["Asset create", "Asset update", "Asset delete", "Person create", "Person update", "Person delete"];

export function mount(root, ctx) {
  const { db, user, loadExcel, askAI, sendEmail, savePrefs } = ctx;
  const isAdmin = user && user.role === "admin";
  const readOnly = user && user.role === "viewer";
  // Each person's own design (A/B/C) and light/dark choice: saved on their user account, cached in this browser.
  const PKEY = "asset-inventory-prefs:" + ((user && user.email) || "me");
  const lsPrefs = () => { try { return JSON.parse(localStorage.getItem(PKEY) || "{}") || {}; } catch { return {}; } };
  const ud = (k) => (user && (user[k] || (user.data && user.data[k]))) || "";
  const PREF = { skin: ud("ui_skin") || lsPrefs().skin || "", theme: ud("ui_theme") || lsPrefs().theme || "auto" };
  function setPref(patch) {
    Object.assign(PREF, patch);
    try { localStorage.setItem(PKEY, JSON.stringify(PREF)); } catch { /* storage blocked: the account copy still saves */ }
    if (savePrefs) Promise.resolve(savePrefs({ ui_skin: PREF.skin, ui_theme: PREF.theme })).catch((e) => console.error(e));
  }
  const me = (user && (user.full_name || user.email)) || "IT";
  let userById = new Map();
  const userName = (id) => (id && userById.get(id)) || "";
  root.innerHTML = SHELL;
  const $ = (id) => root.querySelector("#" + id);
  const view = $("view"), layer = $("layer");
  const cleanDialogs = manageDialogs(root, layer);
  const writeControls = "[data-do],[data-offboard],[data-assignto],[data-addasset],[data-recovered],[data-delivered],[data-addtype],[data-addtag],[data-unscan],[data-step],[data-cell],[data-bulk]:not([data-bulk=clear]),#assignScanned,#cnt,#scan";
  const applyReadOnly = () => {
    if (!readOnly) return;
    root.querySelectorAll(writeControls).forEach((el) => { el.disabled = true; el.setAttribute("aria-disabled", "true"); el.title = "Read-only account"; });
  };
  const readOnlyObserver = new MutationObserver(applyReadOnly);
  if (readOnly) readOnlyObserver.observe(root, { childList: true, subtree: true });
  $("who").innerHTML = `<span>Signed in as</span><b>${esc(me)}</b>`;

  // ---------- state ----------
  let assets = [], people = [], events = [], settings = null;
  let ENT = DEFAULT_ENT.slice(), TYPES = DEFAULT_TYPES.slice(), MINS = {};
  // company-wide stock policy (Settings › Stock targets and alerts)
  let POL = { users: 860, buffer: 10, alertPct: 50, perUser: { Laptop: 1, "Docking Station": 1, Headset: 1, Monitor: 2 }, emails: [], targets: {}, shipEmails: [], shipAssigner: true };
  let alertRecs = null;
  const CODE = { ...CODE0 };
  const S = { skin: ["A", "B", "C"].includes(PREF.skin) ? PREF.skin : "A", teamSkin: "A", ent: "All", q: "", fType: "", fStatus: "", person: null, mode: "Receive", scans: [], session: 0, xlTab: "master", loaded: false, importing: null, stk: null, sl: { type: "", ent: "", q: "", sel: new Set() } };
  let personByEmail = new Map(), kidsBy = new Map(), byId = new Map();
  let openId = null; S.lastPage = "overview";

  // Everyone who has at least one device assigned (Allocated) right now, by email (or name when there is no email).
  // Uses the same keys as personKey(), so the People page and Company users always agree.
  const userKeys = (list = assets) => { const s = new Set(); for (const a of list) if (a.status === "Allocated" && (a.person_email || a.person_name)) s.add(a.person_email ? a.person_email.toLowerCase() : "n:" + a.person_name.toLowerCase()); return s; };
  const countUsers = (list = assets) => userKeys(list).size;
  function reindex() {
    personByEmail = new Map(people.filter((p) => p.email).map((p) => [p.email.toLowerCase(), p]));
    byId = new Map(assets.map((a) => [a.id, a]));
    kidsBy = new Map();
    assets.forEach((a) => { if (a.parent_tag) { const k = kidKey(a); if (!kidsBy.has(k)) kidsBy.set(k, []); kidsBy.get(k).push(a); } });
    const mains = new Map(assets.filter((a) => !a.parent_tag).map((a) => [mainKey(a), a]));
    assets.forEach((a) => { a.p = pOf(a); a._parent = a.parent_tag ? mains.get(kidKey(a)) || null : null; });
    const extra = [...new Set(assets.map((a) => a.entity))].filter((e) => e && !ENT.includes(e));
    ENT_VIEW = [...ENT, ...extra];
    extra.forEach((e) => { if (!MINS[e]) MINS[e] = {}; });
    POL.users = countUsers(); // company users = people with a device assigned right now
    const extraT = [...new Set(assets.map((a) => a.type))].filter((t) => t && !TYPES.includes(t));
    TYPES_VIEW = [...TYPES, ...extraT];
  }
  let ENT_VIEW = ENT.slice(), TYPES_VIEW = TYPES.slice();
  function pOf(a) {
    if (a.person_email) { const p = personByEmail.get(a.person_email.toLowerCase()); if (p) return p; }
    if (a.person_email || a.person_name) return { name: a.person_name || a.person_email, email: a.person_email || "", virtual: true };
    return null;
  }
  const kidsOf = (a) => kidsBy.get(mainKey(a)) || [];
  const inE = (a) => S.ent === "All" || a.entity === S.ent;
  const minFor = (t, e) => (e === "All" ? ENT_VIEW.reduce((s, x) => s + ((MINS[x] || {})[t] ?? 0), 0) : ((MINS[e] || {})[t] ?? 0));
  // stock policy: target = buffer% of users × per-user need; alert when alertPct% of the target is used
  // formula values; a number typed in Settings › Stock targets and alerts overrides them per device type
  const calcTarget = (t, P = POL) => Math.ceil(((P.users * P.buffer) / 100) * (P.perUser[t] || 0));
  const calcAlert = (tg, P = POL) => Math.floor((tg * (100 - P.alertPct)) / 100);
  const ovr = (t) => (POL.targets && POL.targets[t]) || {};
  const target = (t) => (ovr(t).target != null ? ovr(t).target : calcTarget(t));
  const alertAt = (t) => (ovr(t).alert != null ? ovr(t).alert : calcAlert(target(t)));
  const stockOf = (t) => assets.filter((a) => a.type === t && a.status === "In Stock").length;
  const isLow = (t) => target(t) > 0 && stockOf(t) <= alertAt(t);
  const lowTypes = () => TYPES_VIEW.filter(isLow);
  const plural = (t) => (/s$/i.test(t) ? t : t + "s");
  function alertBanner() {
    const low = lowTypes(); if (!low.length || !assets.length) return "";
    return `<div class="alertbar" role="alert" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;background:var(--bad-s);color:var(--fg);border:1px solid var(--bad);border-radius:var(--r);padding:10px 14px"><b style="color:var(--bad)">Reorder needed</b><span>${low.map((t) => `${esc(plural(t))}: ${stockOf(t)} in stock (alert at ${alertAt(t)} · target ${target(t)})`).join(" · ")}</span><a href="#instock" class="btn" style="margin-left:auto;text-decoration:none">Open In stock</a></div>`;
  }
  let alertTimer = null;
  const scheduleAlertCheck = () => { clearTimeout(alertTimer); alertTimer = setTimeout(() => { checkAlerts().catch((e) => console.error(e)); }, 1500); };
  // records each type's alert state so an email goes out once when stock crosses the alert level
  async function checkAlerts() {
    if (ctx.checkStockAlerts) return ctx.checkStockAlerts();
    if (!db.StockAlert || !assets.length) return;
    if (!alertRecs) alertRecs = await db.StockAlert.list("created_date", 200);
    for (const t of TYPES_VIEW) {
      if (!(target(t) > 0)) continue;
      const low = isLow(t); let rec = alertRecs.find((r) => r.type === t);
      const info = { in_stock: stockOf(t), target: target(t), alert_at: alertAt(t) };
      if (low && !(rec && rec.active)) {
        const data = { type: t, active: true, triggered_at: new Date().toISOString(), ...info };
        if (rec) { await db.StockAlert.update(rec.id, data); Object.assign(rec, data); } else { rec = await db.StockAlert.create(data); alertRecs.push(rec); }
      }
      if (low && rec && !rec.notified_at && sendEmail && POL.emails.length) {
        {
          const body = `${plural(t)} are at or below the reorder point.\n\nIn stock now (all entities): ${info.in_stock}\nAlert level (${POL.alertPct}% of the stock target used): ${info.alert_at}\nTarget (${POL.buffer}% of ${POL.users} users x ${POL.perUser[t]} per user): ${info.target}\nOrder about ${info.target - info.in_stock} to get back to target.\n\nOpen Asset Inventory > In stock for the breakdown by entity.`;
          const delivered = { ...(rec.delivered_to || {}) };
          for (const to of POL.emails) {
            if (delivered[to]) continue;
            await sendEmail(to, `Asset Inventory: reorder ${plural(t).toLowerCase()} (${info.in_stock} left)`, body);
            delivered[to] = new Date().toISOString();
            await db.StockAlert.update(rec.id, { delivered_to: delivered });
            rec.delivered_to = delivered;
          }
          await db.StockAlert.update(rec.id, { notified_at: new Date().toISOString() }); rec.notified_at = new Date().toISOString();
        }
      } else if (!low && rec && rec.active) {
        const data = { active: false, notified_at: null, delivered_to: {}, cleared_at: new Date().toISOString(), ...info };
        await db.StockAlert.update(rec.id, data); Object.assign(rec, data);
      }
    }
  }
  const personKey = (p) => (p.email ? p.email.toLowerCase() : "n:" + (p.name || "").toLowerCase());
  const assetsOfPerson = (p) => assets.filter((a) => a.status !== "Decommissioned" && (p.email ? (a.person_email || "").toLowerCase() === p.email.toLowerCase() : !a.person_email && a.person_name === p.name));

  function toast(m) { const t = document.createElement("div"); t.className = "toast"; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2800); }
  async function safe(fn, msg) { try { return await fn(); } catch (e) { console.error(e); toast(`${msg}: ${e?.message || "please try again"}`); throw e; } }

  // ---------- loading ----------
  async function loadAll(E, sort) {
    const out = []; let skip = 0; const size = 500;
    for (;;) { const b = await E.list(sort, size, skip); out.push(...b); if (b.length < size) break; skip += size; }
    return out;
  }
  async function load() {
    const [a, p, s, ev, usr] = await Promise.all([loadAll(db.Asset, "created_date"), loadAll(db.Person, "name"), db.AppSettings.list("created_date", 5), db.AssetEvent.filter({ action: { $nin: AUDIT_ACTIONS } }, "-created_date", 200), db.User.list("name", 500).catch(() => [])]);
    assets = a; people = p; events = ev; settings = s.find((x) => x.key === "main") || null;
    userById = new Map((usr || []).map((u) => [u.id, u.full_name || u.email]));
    if (settings) {
      S.teamSkin = settings.skin || "A";
      S.skin = ["A", "B", "C"].includes(PREF.skin) ? PREF.skin : S.teamSkin;
      if (Array.isArray(settings.entities) && settings.entities.length) ENT = settings.entities.slice();
      if (Array.isArray(settings.types) && settings.types.length) TYPES = settings.types.slice();
      MINS = settings.mins || {};
      if (settings.buffer_pct !== undefined && settings.buffer_pct !== null) POL.buffer = settings.buffer_pct;
      if (settings.alert_pct) POL.alertPct = settings.alert_pct;
      if (settings.per_user && Object.keys(settings.per_user).length) POL.perUser = settings.per_user;
      if (Array.isArray(settings.alert_emails)) POL.emails = settings.alert_emails;
      if (settings.targets && typeof settings.targets === "object") POL.targets = settings.targets;
      if (Array.isArray(settings.ship_emails)) POL.shipEmails = settings.ship_emails;
      POL.shipAssigner = settings.ship_notify_assigner !== false;
    }
    if (!TYPES.includes("Docking Station")) TYPES.splice(Math.min(4, TYPES.length), 0, "Docking Station");
    ENT.forEach((e) => { MINS[e] = MINS[e] || {}; TYPES.forEach((t) => { if (MINS[e][t] === undefined) MINS[e][t] = DEFAULT_MIN[t] ?? 0; }); });
    TYPES.forEach((t) => { if (!CODE[t]) CODE[t] = t.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase(); });
    reindex(); S.loaded = true; render(); scheduleAlertCheck();
  }
  async function saveSettings(patch) {
    const data = { key: "main", skin: S.teamSkin || "A", entities: ENT, types: TYPES, mins: MINS, users: POL.users, buffer_pct: POL.buffer, alert_pct: POL.alertPct, per_user: POL.perUser, alert_emails: POL.emails, targets: POL.targets, ship_emails: POL.shipEmails || [], ship_notify_assigner: POL.shipAssigner !== false, ...patch };
    if (!isAdmin) { toast("Only admins can change settings"); return false; }
    if (settings) { await safe(() => db.AppSettings.update(settings.id, data), "Couldn't save settings"); Object.assign(settings, data); }
    else settings = await safe(() => db.AppSettings.create(data), "Couldn't save settings");
    return true;
  }
  async function saveAsset(a, fields) {
    const data = {}; Object.keys(fields).forEach((k) => { if (SAVE_FIELDS.includes(k)) data[k] = fields[k] ?? ""; });
    data._expected_version = a._version || 0;
    const saved = await safe(() => db.Asset.update(a.id, data), `Couldn't save ${a.tag || a.serial}`);
    Object.assign(a, saved);
    scheduleAlertCheck();
  }
  function logEvent(a, action, detail) {
    const ev = { asset_id: a.id, tag: a.tag || a.serial || "", action, detail: detail || "" };
    const shown = { ...ev, by: me, at: new Date().toISOString() };
    events.unshift(shown); if (a._hist) a._hist.push(shown);
    db.AssetEvent.create(ev).catch((e) => console.error(e));
  }

  // ---------- activity (real events + imported allocations) ----------
  let synth = null;
  function synthEvents() {
    if (!synth) synth = assets.filter((a) => a.since && a.status === "Allocated" && toDate(a.since)).map((a) => ({ d: toDate(a.since), t: `Assigned to ${a.person_name || a.person_email}`, by: a.ticket ? "IT · ticket " + a.ticket : "IT", a }));
    return synth;
  }
  const evText = (e) => (e.detail ? `${e.action}: ${e.detail}` : e.action);
  function recent(n) {
    const real = events.map((e) => ({ d: new Date(e.at || e.created_date), t: evText(e), by: e.by || userName(e.created_by_id), a: byId.get(e.asset_id) || { tag: e.tag, type: "", entity: "" } })).filter((e) => !e.a.entity || inE(e.a));
    const all = real.concat(synthEvents().filter((e) => inE(e.a)));
    return all.sort((x, y) => y.d - x.d).slice(0, n);
  }
  function resOf(t) { if (/^Assigned/.test(t)) return ["Assigned", "--acc"]; if (/Received|Back in stock|Returned|In Stock|Added/.test(t)) return ["In stock", "--ok"]; if (/Repair/.test(t)) return ["Under repair", "--warn"]; if (/Lost/.test(t)) return ["Lost", "--bad"]; if (/Unreturned/.test(t)) return ["Recovery pending", "--orange"]; if (/Disabled/.test(t)) return ["Disabled", "--vio"]; if (/Decommissioned/.test(t)) return ["Retired", "--gray"]; return ["Updated", "--mut"]; }
  const activity = (n) => { const ev = recent(n); if (!ev.length) return '<p class="count">No activity yet.</p>'; return `<div class="scroll"><table class="clist"><thead><tr><th>Date</th><th>Tag</th><th>Type</th><th>Entity</th><th>Result</th><th>Detail</th></tr></thead><tbody>${ev.map((e) => { const [l, c] = resOf(e.t); return `<tr><td class="time">${tm(e.d)}</td><td><span class="tag">${esc(e.a.tag || e.a.serial || "")}</span></td><td>${esc(e.a.type)}</td><td>${esc(e.a.entity)}</td><td><span class="res" style="color:var(${c})">${l}</span></td><td style="color:var(--mut)">${esc(e.t.replace(/^[^:]+: /, ""))}</td></tr>`; }).join("")}</tbody></table></div>`; };
  const WORK = [["Unreturned", "Recover from leavers", "Recovery boxes shipped"], ["Under Repair", "In repair", "Check depot status"], ["Lost", "Lost, needs write-off", "Awaiting manager sign-off"], ["Disabled", "Disabled devices", "Review or decommission"]];
  const workList = (A) => `<div class="work">${WORK.map(([s, l, h]) => `<button class="wi" data-go="||${s}"><i style="background:var(${COL[s][0]})"></i><div>${l}<small>${h}</small></div><b>${A.filter((a) => a.status === s).length}</b></button>`).join("")}</div>`;
  const emptyState = () => `<section class="card empty"><h2 style="margin:0">No devices yet</h2><p class="count" style="margin:0">Import your All_Region_Asset_Report spreadsheet to load every device, monitor and person.</p>${isAdmin ? '<a class="btn p" href="#admin" style="text-decoration:none">Go to Settings › Import from Excel</a>' : '<p class="count" style="margin:0">Ask an admin to import the spreadsheet.</p>'}</section>`;
  const peopleCount = (e) => new Set(assets.filter((a) => a.entity === e && a.status === "Allocated" && (a.person_email || a.person_name)).map((a) => (a.person_email || a.person_name).toLowerCase())).size;

  // ---------- Overview A ----------
  function overviewA() {
    const A = assets.filter(inE); const cols = ["Allocated", "In Stock", "Under Repair", "Lost", "Unreturned", "Disabled", "Decommissioned"];
    const max = Math.max(1, ...TYPES_VIEW.flatMap((t) => cols.map((c) => A.filter((a) => a.type === t && a.status === c).length)));
    const stock = TYPES_VIEW.filter((t) => target(t) > 0).map((t) => ({ t, n: stockOf(t), m: alertAt(t), tg: target(t) }));
    return `<div><h1>Overview</h1><div class="sub">${A.filter((a) => a.status !== "Decommissioned").length.toLocaleString()} active devices · <span title="People with at least one device assigned. This is the Company users number used for stock targets.">${countUsers(A).toLocaleString()} users with devices</span> · ${S.ent === "All" ? "all entities" : esc(S.ent)}</div></div>
  <div class="esum">${ENT_VIEW.map((e) => { const E = assets.filter((a) => a.entity === e); const tot = E.filter((a) => a.status !== "Decommissioned").length || 1; return `<button class="es" data-ent="${esc(e)}" aria-pressed="${S.ent === e}"><span class="l">${esc(e)}</span><span class="n">${E.filter((a) => a.status !== "Decommissioned").length.toLocaleString()}</span><span class="l">${E.filter((a) => a.status === "In Stock").length} in stock · ${E.filter((a) => ["Under Repair", "Lost", "Unreturned", "Disabled"].includes(a.status)).length} need action</span><span class="stack">${cols.slice(0, 6).map((c) => `<i style="width:${(E.filter((a) => a.status === c).length / tot) * 100}%;background:var(${COL[c][0]})"></i>`).join("")}</span></button>`; }).join("")}</div>
  <div class="two"><section class="card"><h2>Management summary · type × status</h2><div class="scroll"><table class="heat"><thead><tr><th>Type</th>${cols.map((c) => `<th>${c === "Decommissioned" ? "Retired" : c === "Unreturned" ? "Unreturned / Recovery" : c}</th>`).join("")}<th>Total</th></tr></thead><tbody>
   ${TYPES_VIEW.map((t) => { const rw = cols.map((c) => A.filter((a) => a.type === t && a.status === c).length); return `<tr><td>${esc(t)}</td>${rw.map((n, i) => (n ? `<td class="c" style="background:color-mix(in srgb, var(${COL[cols[i]][0]}) ${Math.round(8 + (n / max) * 40)}%, transparent)" data-go="|${esc(t)}|${cols[i]}">${n}</td>` : `<td class="z">0</td>`)).join("")}<td><b>${rw.reduce((a, b) => a + b, 0)}</b></td></tr>`; }).join("")}
   <tr class="tot"><td>Total</td>${cols.map((c) => `<td>${A.filter((a) => a.status === c).length}</td>`).join("")}<td>${A.length}</td></tr></tbody></table></div>
   <div class="count" style="margin-top:8px">Cell shade = volume. Click a cell to open those devices.</div></section>
   <div style="display:grid;gap:16px"><section class="card"><h2>Needs action</h2>${workList(A)}</section>
   <section class="card"><h2>Stock vs target · company-wide</h2>${stock.map((s) => { const mx = Math.max(s.n, s.tg) * 1.1 || 1, low = s.n <= s.m; return `<div class="meter"><span>${esc(s.t)}</span><div class="tr"><i style="width:${(s.n / mx) * 100}%;background:var(${low ? "--bad" : "--ok"})"></i><s style="left:${(s.m / mx) * 100}%"></s></div><span style="text-align:right;${low ? "color:var(--bad);font-weight:900" : ""}">${s.n} / ${s.tg}</span></div>`; }).join("")}<div class="count">Bar = in stock · line = alert level (${POL.alertPct}% used) · numbers = in stock / target</div></section></div></div>`;
  }
  // ---------- Overview B ----------
  function overviewB() {
    const order = ["Allocated", "In Stock", "Under Repair", "Unreturned", "Lost", "Disabled"]; const A = assets.filter(inE);
    const ents = (S.ent === "All" ? ENT_VIEW : [S.ent]).map((e) => {
      const E = assets.filter((a) => a.entity === e && a.status !== "Decommissioned");
      const al = [["Unreturned", "recovery pending"], ["Under Repair", "in repair"], ["Lost", "lost"], ["Disabled", "disabled"]].map(([s, l]) => [s, l, E.filter((a) => a.status === s).length]).filter((x) => x[2]);
      return `<section class="ent"><header><b>${esc(e)}</b><small>${peopleCount(e)} people</small></header>
     <div class="big">${E.length.toLocaleString()}<small>active devices</small></div>
     <div class="sbar">${order.map((s) => `<i style="flex:${E.filter((a) => a.status === s).length};background:var(${COL[s][0]})"></i>`).join("")}</div>
     <div class="sleg">${order.slice(0, 3).map((s) => `<span><i style="background:var(${COL[s][0]})"></i>${E.filter((a) => a.status === s).length} ${s.toLowerCase()}</span>`).join("")}</div>
     <div class="devs">${TYPES_VIEW.map((t) => { const n = E.filter((a) => a.type === t && a.status === "In Stock").length, low = isLow(t); return `<button class="dv ${low ? "low" : ""}" data-go="${esc(e)}|${esc(t)}|In Stock" title="${esc(t)}: ${n} in stock here · company-wide ${stockOf(t)} of target ${target(t)}${low ? " · reorder" : ""}">${ic(t)}<b>${n}</b><span>${esc(t)} in stock</span></button>`; }).join("")}</div>
     <div class="alerts">${al.length ? al.map(([s, l, n]) => `<div><i style="background:var(${COL[s][0]})"></i>${n} ${l}</div>`).join("") : '<div style="color:var(--mut)">Nothing needs action</div>'}</div></section>`;
    }).join("");
    return `<div class="ents" ${S.ent !== "All" ? 'style="grid-template-columns:minmax(0,420px)"' : ""}>${ents}</div>
  <div class="two"><section class="card"><h2>Recent activity</h2>${activity(8)}</section><section class="card"><h2>Needs action</h2>${workList(A)}</section></div>`;
  }
  // ---------- Overview C ----------
  function overviewC() {
    const A = assets.filter(inE); const lane = ["In Stock", "Allocated", "Under Repair", "Unreturned", "Lost", "Disabled", "Decommissioned"];
    return `<div style="display:flex;justify-content:space-between;align-items:end;gap:16px;flex-wrap:wrap"><div><h1>Workbench</h1><div class="sub">${S.ent === "All" ? "All entities" : esc(S.ent)} · today</div></div><a class="btn p" href="#scan" style="text-decoration:none;font-size:16px;padding:12px 22px">Start scanning  ▸</a></div>
  <div class="lanes">${lane.map((s) => `<button class="ln" data-go="||${s}" style="border-top-color:var(${COL[s][0]})"><small>${s === "Decommissioned" ? "Retired" : s === "Unreturned" ? "Recovery" : s}</small><b>${A.filter((a) => a.status === s).length}</b></button>`).join("")}</div>
  <div class="two"><section class="card"><h2>Activity list</h2>${activity(12)}</section><section class="card" style="background:transparent;border:none;padding:0"><h2>Today's queue</h2>${workList(A)}<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--mut);margin-top:14px"><span><kbd>/</kbd> search</span><span><kbd>S</kbd> scan</span><span><kbd>Esc</kbd> close</span></div></section></div>`;
  }
  // ---------- shipments in transit (shown on the Overview until marked delivered) ----------
  function shipments() {
    const g = new Map();
    assets.filter((a) => inE(a) && a.status === "Allocated" && (a.tracking_number || a.ship_date) && !a.delivered_date).forEach((a) => {
      const k = `${a.tracking_number || "date:" + a.ship_date}|${(a.person_email || a.person_name || "").toLowerCase()}`;
      if (!g.has(k)) g.set(k, { k, items: [], a }); g.get(k).items.push(a); g.get(k).items.sort((x, y) => !!x._parent - !!y._parent);
    });
    const t0 = today();
    return [...g.values()].map((s) => { const a = s.items.find((x) => !x._parent) || s.a, exp = a.expected_delivery || ""; return { ...s, a, exp, late: exp && exp < t0, due: exp === t0 }; })
      .sort((x, y) => (y.late - x.late) || (x.exp || "9999").localeCompare(y.exp || "9999"));
  }
  function shipmentsCard() {
    const L = shipments(); if (!L.length) return "";
    const late = L.filter((s) => s.late).length;
    const pillS = (s) => (s.late ? '<span class="pill" style="color:var(--bad);background:var(--bad-s)">Late</span>' : s.due ? '<span class="pill" style="color:var(--warn);background:var(--warn-s)">Due today</span>' : '<span class="pill" style="color:var(--acc);background:var(--acc-s)">In transit</span>');
    return `<section class="card shipc"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap"><h2 style="margin:0">Shipments in transit · ${L.length}</h2><span class="count">${late ? `<b style="color:var(--bad)">${late} late</b> · ` : ""}Each shipment stays here until it's marked delivered</span></div>
   <div class="scroll"><table class="dgrid"><thead><tr><th>Status</th><th>Shipped to</th><th>Devices</th><th>Carrier · tracking</th><th>Shipped</th><th>Expected</th><th>Ticket</th><th></th></tr></thead><tbody>
   ${L.map((s) => { const a = s.a, u = trackUrl(a.carrier, a.tracking_number); return `<tr><td>${pillS(s)}</td><td>${esc(a.person_name || a.person_email)}<div class="count">${esc(a.entity)}</div></td><td class="shipdv">${s.items.map((x) => `<button class="lnk" data-asset="${x.id}">${esc(x.tag || x.type)}</button>`).join(", ")}</td><td>${esc(a.carrier || "")}${a.tracking_number ? `<div>${u ? `<a href="${u}" target="_blank" rel="noopener" class="mono">${esc(a.tracking_number)} ↗</a>` : `<span class="mono">${esc(a.tracking_number)}</span>`}</div>` : ""}</td><td>${fmt(a.ship_date) || "—"}</td><td style="${s.late ? "color:var(--bad);font-weight:700" : ""}">${fmt(s.exp) || "—"}</td><td>${esc(a.ticket || "")}</td><td><button class="btn" data-delivered="${esc(s.k)}">Mark delivered</button></td></tr>`; }).join("")}</tbody></table></div></section>`;
  }
  async function markDelivered(k) {
    const s = shipments().find((x) => x.k === k); if (!s) return;
    const d = today();
    for (const a of s.items) { await saveAsset(a, { delivered_date: d }); logEvent(a, "Delivered", `${a.carrier || ""}${a.tracking_number ? " " + a.tracking_number : ""} delivered ${fmt(d)}`.trim()); }
    synth = null; reindex(); render(); toast(`Marked delivered: ${s.items.map((x) => x.tag || x.type).join(", ")}`);
  }
  // ---------- recoveries pending (leavers' devices), shown on the Overview until recovered ----------
  function recoveries() {
    const g = new Map();
    assets.filter((a) => inE(a) && a.status === "Unreturned").forEach((a) => {
      const k = "rec|" + (a.person_email || a.person_name || a.tag || a.id).toLowerCase();
      if (!g.has(k)) g.set(k, { k, items: [] }); g.get(k).items.push(a);
    });
    const t0 = today();
    return [...g.values()].map((r) => { r.items.sort((x, y) => !!x._parent - !!y._parent); const a = r.items.find((x) => x.recovery_tracking) || r.items[0]; const due = r.items.map((x) => x.recovery_due).filter(Boolean).sort()[0] || ""; const since = r.items.map((x) => x.recovery_requested).filter(Boolean).sort()[0] || ""; const days = since ? Math.max(0, Math.round((new Date(t0) - new Date(since)) / 864e5)) : null; return { ...r, a, due, since, days, late: due && due < t0, soon: due && due >= t0 && due <= plusDays(3) }; })
      .sort((x, y) => (y.late - x.late) || (x.due || "9999").localeCompare(y.due || "9999"));
  }
  function recoveriesCard() {
    const L = recoveries(); if (!L.length) return "";
    const late = L.filter((r) => r.late).length;
    const pillR = (r) => (r.late ? '<span class="pill" style="color:var(--bad);background:var(--bad-s)">Overdue</span>' : r.soon ? '<span class="pill" style="color:var(--warn);background:var(--warn-s)">Due soon</span>' : r.a.recovery_tracking ? '<span class="pill" style="color:var(--acc);background:var(--acc-s)">On the way back</span>' : '<span class="pill" style="color:var(--orange);background:var(--orange-s)">Waiting</span>');
    return `<section class="card shipc"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap"><h2 style="margin:0">Recoveries pending · ${L.length}</h2><span class="count">${late ? `<b style="color:var(--bad)">${late} overdue</b> · ` : ""}Each person stays here until their devices are back in stock</span></div>
   <div class="scroll"><table class="dgrid"><thead><tr><th>Status</th><th>Recover from</th><th>Devices</th><th>How · return tracking</th><th>Requested</th><th>Due</th><th></th></tr></thead><tbody>
   ${L.map((r) => { const a = r.a, u = trackUrl(a.recovery_carrier, a.recovery_tracking); return `<tr><td>${pillR(r)}</td><td>${esc(a.person_name || a.person_email || "—")}<div class="count">${esc(a.entity)}</div></td><td class="shipdv">${r.items.map((x) => `<button class="lnk" data-asset="${x.id}">${esc(x.tag || x.type)}</button>`).join(", ")}</td><td>${esc(a.recovery_method || "—")}${a.recovery_tracking ? `<div>${esc(a.recovery_carrier || "")} ${u ? `<a href="${u}" target="_blank" rel="noopener" class="mono">${esc(a.recovery_tracking)} ↗</a>` : `<span class="mono">${esc(a.recovery_tracking)}</span>`}</div>` : `<div class="count">No return tracking yet</div>`}</td><td>${fmt(r.since) || "—"}${r.days != null ? `<div class="count">${r.days} day${r.days === 1 ? "" : "s"} ago</div>` : ""}</td><td style="${r.late ? "color:var(--bad);font-weight:700" : ""}">${fmt(r.due) || "—"}</td><td><button class="btn" data-recovered="${esc(r.k)}">Mark recovered</button></td></tr>`; }).join("")}</tbody></table></div></section>`;
  }
  async function markRecovered(k) {
    const r = recoveries().find((x) => x.k === k); if (!r) return;
    const who = r.a.person_name || r.a.person_email || "";
    for (const a of r.items) { await saveAsset(a, { status: "In Stock", ...CLEAR_ASSIGN }); logEvent(a, "Returned", `recovered${who ? " from " + who : ""}, back in stock`); }
    synth = null; reindex(); render(); scheduleAlertCheck(); toast(`Recovered and back in stock: ${r.items.map((x) => x.tag || x.type).join(", ")}`);
  }
  function trackingCard() {
    const rows = [
      ...shipments().map((s) => ({ kind: "out", k: s.k, a: s.a, items: s.items, late: s.late, soon: s.due, start: s.a.ship_date, due: s.exp, carrier: s.a.carrier, trk: s.a.tracking_number, how: "" })),
      ...recoveries().map((r) => ({ kind: "back", k: r.k, a: r.a, items: r.items, late: r.late, soon: r.soon, start: r.since, due: r.due, carrier: r.a.recovery_carrier, trk: r.a.recovery_tracking, how: r.a.recovery_method, days: r.days })),
    ].sort((x, y) => (!!y.late - !!x.late) || (x.due || "9999").localeCompare(y.due || "9999"));
    if (!rows.length) return "";
    const late = rows.filter((r) => r.late).length, nOut = rows.filter((r) => r.kind === "out").length, nBack = rows.length - nOut;
    const P = (c, bg, t) => `<span class="pill" style="color:var(${c});background:var(${bg})">${t}</span>`;
    const status = (r) => r.late ? P("--bad", "--bad-s", r.kind === "out" ? "Late" : "Overdue") : r.soon ? P("--warn", "--warn-s", r.kind === "out" ? "Due today" : "Due soon") : r.kind === "back" && !r.trk ? P("--orange", "--orange-s", "Waiting") : P("--acc", "--acc-s", r.kind === "out" ? "In transit" : "On the way back");
    const kind = (r) => r.kind === "out" ? '<span class="kind out">→ Shipment</span>' : '<span class="kind back">← Recovery</span>';
    return `<section class="card shipc"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap"><h2 style="margin:0">Shipments and recoveries · ${rows.length}</h2><span class="count">${nOut} going out · ${nBack} coming back${late ? ` · <b style="color:var(--bad)">${late} late</b>` : ""} · each stays here until delivered or recovered</span></div>
   <div class="scroll"><table class="dgrid"><thead><tr><th>Type</th><th>Status</th><th>Person</th><th>Devices</th><th>Carrier · tracking</th><th>Started</th><th>Due</th><th></th></tr></thead><tbody>
   ${rows.map((r) => { const a = r.a, u = trackUrl(r.carrier, r.trk); return `<tr><td>${kind(r)}</td><td>${status(r)}</td><td>${esc(a.person_name || a.person_email || "—")}<div class="count">${esc(a.entity)}</div></td><td class="shipdv">${r.items.map((x) => `<button class="lnk" data-asset="${x.id}" title="${esc(x.type)}">${esc(x.tag || x.type)}</button>`).join("")}</td><td>${r.how ? `<div class="count">${esc(r.how)}</div>` : ""}${esc(r.carrier || "")}${r.trk ? ` ${u ? `<a href="${u}" target="_blank" rel="noopener" class="mono">${esc(r.trk)} ↗</a>` : `<span class="mono">${esc(r.trk)}</span>`}` : (r.kind === "back" ? '<div class="count">No return tracking yet</div>' : "")}</td><td>${fmt(r.start) || "—"}${r.kind === "back" && r.days != null ? `<div class="count">${r.days} day${r.days === 1 ? "" : "s"} ago</div>` : ""}</td><td style="${r.late ? "color:var(--bad);font-weight:700" : ""}">${fmt(r.due) || "—"}</td><td>${r.kind === "out" ? `<button class="btn" data-delivered="${esc(r.k)}">Mark delivered</button>` : `<button class="btn" data-recovered="${esc(r.k)}">Mark recovered</button>`}</td></tr>`; }).join("")}</tbody></table></div></section>`;
  }
  const overviewSkin = () => (S.skin === "B" ? overviewB() : S.skin === "C" ? overviewC() : overviewA());
  const overview = () => {
    if (!assets.length) return emptyState();
    const v = overviewSkin(), card = trackingCard();
    if (!card || (S.skin !== "A" && S.skin)) return card + v;
    const i = v.indexOf("</div>") + 6; return v.slice(0, i) + card + v.slice(i); // design A: below the Overview heading
  };

  // ---------- Project totals (live) ----------
  function projectsView() {
    if (!assets.length) return emptyState();
    const live = assets.filter((a) => a.status === "Allocated" || a.status === "In Stock");
    const names = [...ENT_VIEW]; const PT = ["Laptop", "Desktop", "MacBook", "Monitor"];
    const g = (p, t, s) => live.filter((a) => a.entity === p && a.type === t && a.status === s).length;
    const tot = (p) => PT.reduce((x, t) => x + g(p, t, "Allocated") + g(p, t, "In Stock"), 0);
    const st = (p, s) => PT.reduce((x, t) => x + g(p, t, s), 0);
    const grand = names.reduce((x, p) => x + tot(p), 0) || 1; const mx = Math.max(1, ...names.map(tot));
    const cell = (p, t) => { const a = g(p, t, "Allocated"), i = g(p, t, "In Stock"); return a + i ? `<td class="num"><b>${(a + i).toLocaleString()}</b><small>${a} alloc · ${i} stock</small></td>` : `<td class="num z">—</td>`; };
    const tileTypes = TYPES_VIEW; const sel = S.ent === "All" ? names : names.filter((p) => p === S.ent);
    return `<style>.ttiles{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px}@media (max-width:1300px){.ttiles{grid-template-columns:repeat(3,minmax(0,1fr))}}@media (max-width:640px){.ttiles{grid-template-columns:minmax(0,1fr)}}.tt{background:var(--soft);border-radius:var(--r);padding:14px;display:grid;gap:8px;align-content:start}.tt.none{opacity:.7}.tth{display:flex;gap:8px;align-items:center;font-weight:700}.tth svg{width:22px;height:22px;color:var(--acc)}.ttn{font-size:calc(var(--big)*.85);font-weight:900;line-height:1;font-variant-numeric:tabular-nums}.tts{display:grid;gap:2px;font-size:12px;color:var(--mut)}.tts i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px}.ttby{display:grid;gap:3px;font-size:12px;border-top:1px solid var(--line);padding-top:8px}.ttby div{display:flex;justify-content:space-between;gap:8px}.ttby b{font-variant-numeric:tabular-nums}.pcards{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:12px}@media (max-width:1300px){.pcards{grid-template-columns:repeat(3,minmax(0,1fr))}}@media (max-width:640px){.pcards{grid-template-columns:minmax(0,1fr)}}
  .pc{background:var(--surf);border:1px solid var(--line);border-radius:var(--r);padding:16px;display:grid;gap:10px;align-content:start}.pc.flag{border-style:dashed}.pc header{display:flex;justify-content:space-between;gap:6px;align-items:baseline}.pc header b{font-weight:800;font-size:15px}.pc header small{color:var(--mut);font-size:12px}
  .pc .split{display:flex;height:10px;border-radius:5px;overflow:hidden;gap:2px;background:var(--soft)}.pc .ty{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}.pc .ty span{background:var(--soft);border-radius:8px;padding:6px 8px;display:grid;grid-template-columns:auto 1fr;column-gap:6px;align-items:center;font-size:11px;color:var(--mut)}.pc .ty span svg{grid-row:span 2}.pc .ty span svg{width:18px;height:18px}.pc .ty span b{font-size:14px;color:var(--fg);font-variant-numeric:tabular-nums}
  .ptab{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}.ptab th{font-size:12px;color:var(--mut);font-weight:700;text-align:right;padding:8px 12px;border-bottom:2px solid var(--line);white-space:nowrap}.ptab th:first-child,.ptab td:first-child{text-align:left}.ptab td{padding:9px 12px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap;vertical-align:top}.ptab td small{display:block;color:var(--mut);font-size:11px}.ptab td.z{color:var(--mut)}.ptab tr.tot td{font-weight:900;border-bottom:none;background:var(--soft)}.ptab .bar{display:inline-block;height:8px;border-radius:4px;background:var(--acc);vertical-align:middle;margin-right:8px}</style>
  <div><h1>Project totals</h1><div class="sub">Live counts from every device record${S.ent === "All" ? "" : " · filtered to " + esc(S.ent)}. Monitors are counted as their own devices, so totals are higher than the sheet's row count.</div></div>
  <section class="card"><h2>Totals by device type${S.ent === "All" ? " · all entities" : " · " + esc(S.ent)}</h2><div class="ttiles">${tileTypes.map((t) => { const a = sel.reduce((x, p) => x + g(p, t, "Allocated"), 0), i = sel.reduce((x, p) => x + g(p, t, "In Stock"), 0), n = a + i; const by = sel.filter((p) => g(p, t, "Allocated") + g(p, t, "In Stock")).map((p) => [p, g(p, t, "Allocated") + g(p, t, "In Stock")]).sort((x, y) => y[1] - x[1]); return `<div class="tt ${n ? "" : "none"}"><div class="tth">${ic(t)}<span>${esc(t)}s</span></div><div class="ttn">${n.toLocaleString()}</div><div class="tts"><span><i style="background:var(--acc)"></i>${a.toLocaleString()} allocated</span><span><i style="background:var(--ok)"></i>${i.toLocaleString()} in stock</span></div>${n ? `<div class="ttby">${by.map(([p, v]) => `<div><span>${esc(p)}</span><b>${v.toLocaleString()}</b></div>`).join("")}</div>` : '<div class="count">None yet. Add them with Add asset.</div>'}</div>`; }).join("")}</div></section>
  <div class="pcards">${names.map((p) => { const a = st(p, "Allocated"), i = st(p, "In Stock"), t = a + i; return `<section class="pc ${p === "Unassigned" || !t ? "flag" : ""}"><header><b>${esc(p)}</b><small>${peopleCount(p)} people</small></header><div class="big" style="font-size:calc(var(--big)*.8)">${t.toLocaleString()}<small>devices</small></div><div class="split"><i style="flex:${a};background:var(--acc)"></i><i style="flex:${i};background:var(--ok)"></i></div><div class="sleg"><span><i style="background:var(--acc)"></i>${a.toLocaleString()} allocated</span><span><i style="background:var(--ok)"></i>${i} in stock</span></div><div class="ty">${PT.map((ty) => `<span>${ic(ty)}<b>${(g(p, ty, "Allocated") + g(p, ty, "In Stock")).toLocaleString()}</b>${ty}</span>`).join("")}</div>${!t && p !== "Unassigned" ? '<div class="count">New entity · no devices yet</div>' : p === "Unassigned" ? '<div class="count">No company or project in the sheet</div>' : ""}</section>`; }).join("")}</div>
  <section class="card"><h2>Totals by project and device type</h2><div class="scroll"><table class="ptab"><thead><tr><th>Project</th>${PT.map((t) => `<th>${t}</th>`).join("")}<th>Allocated</th><th>In stock</th><th>Total</th><th style="text-align:left">Share of all devices</th></tr></thead><tbody>
   ${names.map((p) => `<tr><td><b>${esc(p)}</b></td>${PT.map((t) => cell(p, t)).join("")}<td>${st(p, "Allocated").toLocaleString()}</td><td>${st(p, "In Stock")}</td><td><b>${tot(p).toLocaleString()}</b></td><td style="text-align:left"><span class="bar" style="width:${Math.max(2, (tot(p) / mx) * 160)}px"></span>${Math.round((tot(p) / grand) * 100)}%</td></tr>`).join("")}
   <tr class="tot"><td>Grand total</td>${PT.map((t) => `<td>${names.reduce((x, p) => x + g(p, t, "Allocated") + g(p, t, "In Stock"), 0).toLocaleString()}</td>`).join("")}<td>${names.reduce((x, p) => x + st(p, "Allocated"), 0).toLocaleString()}</td><td>${names.reduce((x, p) => x + st(p, "In Stock"), 0)}</td><td>${names.reduce((x, p) => x + tot(p), 0).toLocaleString()}</td><td></td></tr></tbody></table></div>
   <p class="count" style="margin:10px 0 0">Counts Allocated and In Stock devices. Lost, Under Repair, Recovery and Retired devices are on the Overview.</p></section>`;
  }
  // ---------- In stock (live, company-wide targets) ----------
  function instockView() {
    if (S.stk) return typeStockView();
    const A = assets.filter((a) => a.status === "In Stock"); const ents = ENT_VIEW;
    const rows = TYPES_VIEW.map((t) => { const n = A.filter((a) => a.type === t).length, tg = target(t), al = alertAt(t); const used = tg ? Math.max(0, Math.min(100, Math.round(((tg - n) / tg) * 100))) : 0; return { t, n, tg, al, used, low: tg > 0 && n <= al }; });
    const total = A.length, lowN = rows.filter((x) => x.low).length, withT = rows.filter((x) => x.tg > 0), noT = rows.filter((x) => !x.tg);
    const tile = (x) => `<button class="itile ${x.low ? "low" : ""}" data-stk="${esc(x.t)}" title="Open ${esc(x.t)} stock"><div class="h"><span>${ic(x.t)}${esc(x.t)}</span>${x.low ? "<em>REORDER</em>" : x.tg ? '<em class="ok">OK</em>' : ""}</div><div class="n">${x.n}</div>${x.tg ? `<div class="m">Target ${x.tg} · alert at ${x.al}</div><div class="ubar" title="${x.used}% of the buffer used"><i style="width:${x.used}%"></i><s style="left:${POL.alertPct}%"></s></div><div class="m">${x.used}% used${x.low ? ` · order about ${x.tg - x.n} to refill` : ""}</div>` : '<div class="m">No stock target</div>'}<div class="by">${ents.map((e) => { const c = A.filter((a) => a.type === x.t && a.entity === e).length; return c ? `<div><span>${esc(e)}</span><b>${c}</b></div>` : ""; }).join("") || "<div><span>None in stock</span><b></b></div>"}</div></button>`;
    return `<style>.isum{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}.itile{all:unset;box-sizing:border-box;cursor:pointer;background:var(--surf);border:1px solid var(--line);border-radius:var(--r);padding:16px;display:grid;gap:8px;align-content:start;color:var(--fg)}.itile:hover{border-color:var(--acc)}.itile:focus-visible{outline:2px solid var(--acc)}.itile.low{background:var(--bad-s);border-color:var(--bad)}
  .itile .h{display:flex;justify-content:space-between;align-items:center;font-weight:700}.itile .h span{display:flex;gap:8px;align-items:center}.itile svg{width:24px;height:24px;color:var(--acc)}.itile.low svg{color:var(--bad)}.itile .n{font-size:calc(var(--big)*.9);font-weight:900;line-height:1;font-variant-numeric:tabular-nums}.itile .m{font-size:12px;color:var(--mut)}.itile em{font-style:normal;font-size:11px;font-weight:800;color:var(--bad);letter-spacing:.05em}.itile em.ok{color:var(--ok)}
  .ubar{height:8px;border-radius:4px;background:var(--soft);position:relative;overflow:hidden}.ubar i{position:absolute;inset:0 auto 0 0;background:var(--acc)}.itile.low .ubar i{background:var(--bad)}.ubar s{position:absolute;top:0;bottom:0;width:2px;background:var(--fg)}
  .itile .by{display:grid;gap:2px;font-size:12px;border-top:1px solid var(--line);padding-top:8px}.itile .by div{display:flex;justify-content:space-between;gap:8px}.itot{display:flex;gap:32px;flex-wrap:wrap;align-items:end}.itot .n{font-size:var(--big);font-weight:900;line-height:1;font-variant-numeric:tabular-nums}.stkname{color:var(--acc);font-weight:700;text-decoration:none}.stkname:hover{text-decoration:underline}td.ec{padding:4px 6px !important;text-align:right}.cellin{font:inherit;font-variant-numeric:tabular-nums;width:64px;text-align:right;padding:5px 8px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--fg)}.cellin.zero{color:var(--mut)}.cellin:hover{border-color:var(--line);background:var(--surf)}.cellin:focus{border-color:var(--acc);background:var(--surf);outline:none;color:var(--fg)}.cellin.busy{opacity:.5}</style>
  <div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:end"><div><h1>In stock</h1><div class="sub">Company-wide stock, bought in bulk and shared by all entities · updates live as devices are added, scanned, returned or assigned</div></div><button class="btn p" data-addasset>Add asset</button></div>
  <section class="card itot"><div><div class="count">Total available</div><div class="n">${total.toLocaleString()}</div></div><div><div class="count">Types to reorder</div><div class="n" style="color:var(${lowN ? "--bad" : "--ok"})">${lowN}</div></div><div style="flex:1;min-width:240px"><div class="count">Stock policy</div><div style="font-size:14px;margin-top:4px">Keep <b>${POL.buffer}%</b> of <b>${POL.users.toLocaleString()}</b> users in stock · alert when <b>${POL.alertPct}%</b> of it is used${isAdmin ? ' · <a href="#admin">change</a>' : ""}</div></div></section>
  <div class="isum">${withT.map(tile).join("")}</div>
  ${noT.length ? `<h2 style="margin:4px 0 0">Other device types</h2><div class="isum">${noT.map(tile).join("")}</div>` : ""}
  <section class="card"><h2>In stock by entity</h2><div class="scroll"><table class="heat"><thead><tr><th>Type</th>${ents.map((e) => `<th>${esc(e)}</th>`).join("")}<th>Total</th><th>Target</th><th>Alert at</th><th>Status</th></tr></thead><tbody>
   ${rows.map((x) => `<tr><td><a href="#" class="stkname" data-stk="${esc(x.t)}" title="Open ${esc(x.t)} stock">${esc(x.t)} ›</a></td>${ents.map((e) => { const n = A.filter((a) => a.type === x.t && a.entity === e).length; return `<td class="ec"><input class="cellin${n ? "" : " zero"}" type="number" min="0" step="1" inputmode="numeric" data-cell="${esc(x.t)}|${esc(e)}" value="${n}" aria-label="${esc(x.t)} in stock at ${esc(e)}"></td>`; }).join("")}<td><b>${x.n}</b></td><td>${x.tg || "—"}</td><td>${x.tg ? x.al : "—"}</td><td>${x.tg ? (x.low ? '<span class="pill" style="color:var(--bad);background:var(--bad-s)">Reorder</span>' : '<span class="pill" style="color:var(--ok);background:var(--ok-s)">OK</span>') : "—"}</td></tr>`).join("")}
   <tr class="tot"><td>Total</td>${ents.map((e) => `<td>${A.filter((a) => a.entity === e).length}</td>`).join("")}<td>${total}</td><td></td><td></td><td></td></tr></tbody></table></div>
   <p class="count" style="margin:10px 0 0">Targets are company-wide because stock is bought in bulk and shared. The entity columns show where the spare devices are today. Click any number to type the current count; the totals update when you press Enter or click away. Click a device type for its full count page. To hand out a device, use <a href="#stock">In stock assets</a>.</p></section>`;
  }
  // ---------- one device type: company-wide count you can change by hand ----------
  const placeholders = (t) => assets.filter((a) => a.type === t && a.status === "In Stock" && !a.tag && !a.serial);
  function typeStockView() {
    const t = S.stk.type, n = stockOf(t), tg = target(t), low = isLow(t), ph = placeholders(t).length;
    const inS = assets.filter((a) => a.type === t && a.status === "In Stock");
    const ents = [...new Set([...ENT_VIEW, ...inS.map((a) => a.entity)])];
    const other = ["Under Repair", "Disabled", "Lost", "Unreturned"].map((s) => [s, assets.filter((a) => a.type === t && a.status === s).length]).filter((x) => x[1]);
    const alloc = assets.filter((a) => a.type === t && a.status === "Allocated").length;
    return `<style>.cnt{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:16px}.cntbox{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.cntbox input{font:inherit;font-size:calc(var(--big)*1.1);font-weight:900;width:150px;text-align:center;padding:6px 8px;border:2px solid var(--line);border-radius:var(--rb);background:var(--surf);color:var(--fg);font-variant-numeric:tabular-nums}.cntbox input:focus{border-color:var(--acc);outline:none}.step{font:inherit;font-size:24px;font-weight:800;width:48px;height:48px;border-radius:var(--rb);border:1px solid var(--line);background:var(--soft);color:var(--fg);cursor:pointer}.kpis{display:flex;gap:28px;flex-wrap:wrap}.kpis .n{font-size:calc(var(--big)*.75);font-weight:900;line-height:1;font-variant-numeric:tabular-nums}.ebars{display:grid;gap:8px}.ebars div{display:grid;grid-template-columns:140px minmax(0,1fr) 44px;gap:10px;align-items:center;font-size:14px}.ebars i{display:block;height:10px;border-radius:5px;background:var(--acc)}.ebars b{text-align:right;font-variant-numeric:tabular-nums}@media (max-width:860px){.cnt{grid-template-columns:minmax(0,1fr)}}</style>
  <div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:end"><div><button class="btn" data-stkback style="margin-bottom:8px">‹ All stock</button><h1>${esc(t)}</h1><div class="sub">Company-wide count of ${esc(plural(t).toLowerCase())} in stock. Change the number when you receive or remove stock.</div></div><button class="btn p" data-golist="${esc(t)}">Assign ${/^[aeiou]/i.test(t) ? "an" : "a"} ${esc(t.toLowerCase())} →</button></div>
  <div class="cnt"><section class="card" style="display:grid;gap:14px"><h2 style="margin:0">In stock · all entities</h2>
    <form id="cntf" style="display:grid;gap:12px"><div class="cntbox"><button type="button" class="step" data-step="-1" aria-label="One less">−</button><input id="cnt" type="number" min="0" value="${n}" aria-label="${esc(t)} in stock"><button type="button" class="step" data-step="1" aria-label="One more">+</button>
     ${tg ? `<span class="pill" style="${low ? "color:var(--bad);background:var(--bad-s)" : "color:var(--ok);background:var(--ok-s)"}">${low ? "Reorder · order about " + (tg - n) : "OK"}</span>` : ""}</div>
     <div id="cntmore" class="filters" style="display:none"><label class="count" for="cnt-note" style="flex:1">Note <input id="cnt-note" class="minin" style="width:100%;text-align:left" placeholder="e.g. PO 4512 received"></label><button class="btn p" type="submit">Save count</button></div>
     <p class="count" id="cnthint" style="margin:0">Type the new number or use − / +. Added units show as “No tag” in In stock assets until you tag them.${ph ? ` ${ph} untagged now.` : ""}</p></form>
    <div class="kpis">${tg ? `<div><div class="count">Target</div><div class="n">${tg}</div></div><div><div class="count">Alert at</div><div class="n">${alertAt(t)}</div></div>` : '<div class="count">No stock target for this type. Set how many each user needs in Settings.</div>'}<div><div class="count">Assigned to users</div><div class="n">${alloc.toLocaleString()}</div></div>${other.map(([s, c]) => `<div><div class="count">${s}</div><div class="n">${c}</div></div>`).join("")}</div></section>
   <section class="card"><h2>Where the stock is</h2><div class="ebars">${ents.map((e) => { const c = inS.filter((a) => a.entity === e).length; return `<div><span>${esc(e)}</span><span>${c ? `<i style="width:${(c / Math.max(1, ...ents.map((x) => inS.filter((a) => a.entity === x).length))) * 100}%"></i>` : ""}</span><b style="${c ? "" : "color:var(--mut);font-weight:400"}">${c}</b></div>`; }).join("")}</div>
    <p class="count" style="margin:12px 0 0">To see or assign the actual ${esc(plural(t).toLowerCase())}, open <a href="#" data-golist="${esc(t)}">In stock assets</a>.</p></section></div>`;
  }
  async function saveCount(t, want, ent, note, only) {
    const cur = only ? assets.filter((a) => a.type === t && a.status === "In Stock" && a.entity === only).length : stockOf(t); want = Math.max(0, Math.floor(want)); const diff = want - cur;
    if (!diff) return true;
    if (diff > 0) {
      const recs = Array.from({ length: diff }, () => ({ type: t, entity: ent, status: "In Stock", tag: "", condition: "New", notes: "Added by stock count, tag when received" }));
      const made = await safe(() => db.Asset.bulkCreate(recs), "Couldn't update the count");
      if (Array.isArray(made)) made.forEach((a) => assets.push(a)); else await load();
    } else {
      if (!isAdmin) { toast("Only admins can lower a count. Mark the device Lost, Disabled or Decommissioned instead."); return false; }
      const ph = placeholders(t).filter((a) => !only || a.entity === only).sort((x, y) => String(y.created_date || "").localeCompare(String(x.created_date || "")));
      if (ph.length < -diff) { toast(`Only ${ph.length} untagged ${plural(t).toLowerCase()}${only ? " at " + only : ""} can be removed by count. Open In stock assets and mark the tagged ones Lost, Disabled or Decommissioned.`); return false; }
      for (const a of ph.slice(0, -diff)) { await safe(() => db.Asset.delete(a.id), "Couldn't update the count"); assets = assets.filter((x) => x.id !== a.id); }
    }
    logEvent({ id: "", tag: `${t} stock` }, "Count", `${only ? only + ": " : ""}${cur} → ${want}${diff > 0 ? ` (+${diff} as ${ent})` : ` (${diff})`}${note ? " — " + note : ""}`);
    synth = null; reindex(); render(); scheduleAlertCheck(); toast(`${t} in stock${only ? " at " + only : ""}: ${cur} → ${want}`); return true;
  }
  // ---------- In stock assets: every spare device, ready to hand out ----------
  const stkList = () => { const k = S.sl; const q = (k.q || "").trim().toLowerCase(); return assets.filter((a) => a.status === "In Stock" && (!k.type || a.type === k.type) && (!k.ent || a.entity === k.ent) && (!q || [a.tag, a.serial, a.model, a.mac, a.notes, a.entity, a.type].join(" ").toLowerCase().includes(q))).sort((x, y) => (x.type || "").localeCompare(y.type || "") || (x.entity || "").localeCompare(y.entity || "") || (x.tag || "~").localeCompare(y.tag || "~")); };
  function stockListView() {
    const k = S.sl, L = stkList(), sel = k.sel, A = assets.filter((a) => a.status === "In Stock");
    [...sel].forEach((id) => { if (!L.some((a) => a.id === id)) sel.delete(id); });
    const types = TYPES_VIEW.filter((t) => A.some((a) => a.type === t));
    // one shared column list: the header and every row are built from this, so they can never disagree
    const cols = [
      { head: `<th class="cb"><input type="checkbox" id="stkall" aria-label="Select all" ${L.length && L.slice(0, 500).every((a) => sel.has(a.id)) ? "checked" : ""}></th>`, cell: (a) => `<td class="cb"><input type="checkbox" class="stkcb" data-id="${a.id}" aria-label="Select ${esc(a.tag || a.serial || a.type)}" ${sel.has(a.id) ? "checked" : ""}></td>` },
      { head: `<th>Tag / hostname</th>`, cell: (a) => `<td>${a.tag ? `<span class="tag">${esc(a.tag)}</span>` : '<span class="notag">No tag</span>'}</td>` },
      { head: `<th>Type</th>`, cell: (a) => `<td>${esc(a.type)}</td>` },
      { head: `<th>Serial</th>`, cell: (a) => `<td class="mono">${esc(a.serial)}</td>` },
      { head: `<th>Make / model</th>`, cell: (a) => `<td>${esc(a.model)}</td>` },
      { head: `<th>Entity</th>`, cell: (a) => `<td>${esc(a.entity)}</td>` },
      { head: `<th>Condition</th>`, cell: (a) => `<td>${esc(a.condition)}</td>` },
      { head: `<th>Notes</th>`, cell: (a) => `<td style="color:var(--mut)">${esc(a.notes)}</td>` },
    ];
    return `<style>.chips{display:flex;gap:6px;flex-wrap:wrap}.chip{all:unset;cursor:pointer;padding:6px 12px;border-radius:999px;border:1px solid var(--line);font-size:13px;background:var(--surf);color:var(--fg)}.chip[aria-pressed=true]{background:var(--acc);border-color:var(--acc);color:#fff}.chip b{margin-left:4px}.bulkbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 12px;border-radius:var(--r);background:var(--acc-s)}.dgrid td.cb,.dgrid th.cb{width:34px}.notag{font-size:12px;color:var(--warn);font-weight:700}</style>
  <div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:end"><div><h1>In stock assets</h1><div class="sub">Every spare device. Select one or more and assign them to a new hire or a current user. Assigned devices leave stock automatically.</div></div><button class="btn p" data-addasset>Add asset</button></div>
  <section class="card" style="display:grid;gap:12px">
   <div class="filters"><input type="search" id="slq" placeholder="Filter by tag, serial, model or note…" value="${esc(k.q || "")}" aria-label="Filter"><select id="slent" aria-label="Entity"><option value="">All entities</option>${ENT_VIEW.map((e) => `<option ${k.ent === e ? "selected" : ""}>${esc(e)}</option>`).join("")}</select></div>
   <div class="chips" role="group" aria-label="Device type"><button class="chip" data-sltype="" aria-pressed="${!k.type}">All types<b>${A.length}</b></button>${types.map((t) => `<button class="chip" data-sltype="${esc(t)}" aria-pressed="${k.type === t}">${esc(t)}<b>${A.filter((a) => a.type === t).length}</b></button>`).join("")}</div>
   ${sel.size ? `<div class="bulkbar"><b>${sel.size} selected</b><button class="btn p" data-bulk="newhire">Assign to new hire</button><button class="btn p" data-bulk="assign">Assign to a current user</button><button class="btn" data-bulk="move">Move to entity</button><button class="btn" data-bulk="status">Change status</button><button class="btn" data-bulk="edit">Edit model / condition</button><button class="btn" data-bulk="clear">Clear</button></div>` : `<div class="count">${L.length} device${L.length === 1 ? "" : "s"} in stock${k.type ? " · " + esc(k.type) : ""}${k.ent ? " · " + esc(k.ent) : ""} · tick the boxes to assign or change them</div>`}
   <div class="scroll"><table class="dgrid"><thead><tr>${cols.map((c) => c.head).join("")}</tr></thead><tbody>
   ${L.slice(0, 500).map((a) => `<tr tabindex="0" data-asset="${a.id}">${cols.map((c) => c.cell(a)).join("")}</tr>`).join("") || `<tr><td colspan="${cols.length}" style="color:var(--mut);padding:18px">Nothing in stock here.</td></tr>`}</tbody></table></div>
   ${L.length > 500 ? `<div class="count">Showing the first 500. Use the filters to narrow the list.</div>` : ""}</section>`;
  }
  function bulkPanel(mode) {
    const list = stkList().filter((a) => S.sl.sel.has(a.id)); if (!list.length) return;
    if (mode === "assign" || mode === "newhire") { assignPanel(list, "", mode === "newhire" ? "new" : "existing"); return; }
    const title = { move: "Move to entity", status: "Change status", edit: "Edit model / condition" }[mode];
    layer.innerHTML = `<div class="scrim" data-close></div><aside class="panel" role="dialog" aria-modal="true" aria-label="${title}"><div class="ph"><div style="flex:1"><b style="font-size:16px">${title} · ${list.length} device${list.length === 1 ? "" : "s"}</b><div class="count">${list.slice(0, 30).map((a) => esc(a.tag || a.serial || a.type + " (no tag)")).join(", ")}${list.length > 30 ? ` and ${list.length - 30} more` : ""}</div></div><button class="btn" data-close>Close</button></div>
  <div class="pb"><form class="form" id="bkf" data-mode="${mode}">
   ${mode === "move" ? `<label for="bk-ent">New entity<select id="bk-ent">${ENT_VIEW.map((x) => `<option>${esc(x)}</option>`).join("")}</select></label>` : ""}
   ${mode === "status" ? `<label for="bk-st">New status<select id="bk-st">${["Under Repair", "Disabled", "Lost", "Decommissioned"].map((s) => `<option>${s}</option>`).join("")}</select></label><label for="fw">If decommissioning: data wipe / disposal<select id="fw"><option>Drive wiped, certificate on file</option><option>Drive destroyed, vendor certificate</option><option>Returned to lessor</option><option>Not applicable (no storage)</option></select></label>` : ""}
   ${mode === "edit" ? `<label for="bk-model">Make / model (leave blank to keep each one's)<input id="bk-model"></label><label for="bk-cond">Condition (leave blank to keep)<input id="bk-cond" placeholder="New, Used, Ramp-up"></label>` : ""}
   <label for="fr">Reason / note${mode === "status" ? " (required)" : ""}<textarea id="fr" rows="2"></textarea></label>
   <div class="acts"><button class="btn p" type="submit">Apply to ${list.length}</button><button class="btn" type="button" data-close>Cancel</button></div></form>
   <p class="count" style="margin:0">Each device's history records the change.</p></div></aside>`;
    layer.querySelector("#bkf select, #bkf input")?.focus();
    layer.querySelector("#bkf").addEventListener("submit", async (ev) => {
      ev.preventDefault(); const f = ev.target.elements, note = f.fr.value.trim(), btn = ev.target.querySelector("button[type=submit]");
      if (mode === "status" && !note) { f.fr.setCustomValidity("Add a reason so the history explains this change."); f.fr.reportValidity(); return; }
      btn.disabled = true; let done = 0;
      try {
        for (const a of list) {
          if (mode === "move") { const to = f["bk-ent"].value; if (a.entity === to) continue; const from = a.entity; await saveAsset(a, { entity: to }); logEvent(a, "Edited", `entity: ${from} → ${to}${note ? " — " + note : ""}`); }
          else if (mode === "status") { const s = f["bk-st"].value; const fields = { status: s }; if (s === "Decommissioned") Object.assign(fields, { person_email: "", person_name: "" }); await saveAsset(a, fields); logEvent(a, s, s === "Decommissioned" ? `${note} · ${f.fw.value}` : note); }
          else { const ch = {}, d = []; const m = f["bk-model"].value.trim(), c = f["bk-cond"].value.trim(); if (m && m !== (a.model || "")) { ch.model = m; d.push(`model: ${a.model || "—"} → ${m}`); } if (c && c !== (a.condition || "")) { ch.condition = c; d.push(`condition: ${a.condition || "—"} → ${c}`); } if (!d.length) continue; await saveAsset(a, ch); logEvent(a, "Edited", d.join("; ") + (note ? " — " + note : "")); }
          done++;
        }
      } finally { btn.disabled = false; }
      synth = null; reindex(); S.sl.sel.clear(); layer.innerHTML = ""; render(); toast(done ? `${done} device(s) updated and logged in history` : "Nothing changed");
    });
  }
  // ---------- Assets ----------
  function filtered() { const q = S.q.trim().toLowerCase(); return assets.filter((a) => inE(a) && (!S.fType || a.type === S.fType) && (!S.fStatus || a.status === S.fStatus) && (!q || [a.tag, a.serial, a.mac, a.model, a.ticket, a.person_name, a.person_email].join(" ").toLowerCase().includes(q))); }
  let pageSize = 100;
  function assetsView() {
    const Fd = filtered(), sh = Fd.slice(0, pageSize);
    // one shared column list: the header and every row are built from this, so they can never disagree
    const cols = [
      { head: `<th>Tag / hostname</th>`, cell: (a) => `<td><span class="tag">${esc(a.tag || "—")}</span></td>` },
      { head: `<th>Type</th>`, cell: (a) => `<td>${esc(a.type)}</td>` },
      { head: `<th>Serial</th>`, cell: (a) => `<td class="mono">${esc(a.serial)}</td>` },
      { head: `<th>Status</th>`, cell: (a) => `<td>${pill(a.status)}</td>` },
      { head: `<th>Entity</th>`, cell: (a) => `<td>${esc(a.entity)}</td>` },
      { head: `<th>Assigned to</th>`, cell: (a) => `<td>${a.p ? esc(a.p.name) : '<span style="color:var(--mut)">—</span>'}</td>` },
      { head: `<th>Email</th>`, cell: (a) => `<td class="mono">${esc(a.person_email || "")}</td>` },
      { head: `<th>Since</th>`, cell: (a) => `<td>${fmt(a.since)}</td>` },
    ];
    return `<div><h1>Assets</h1><div class="sub">One record per device. Monitors link to the computer they sit with.</div></div>
  <section class="card" style="display:grid;gap:12px">
   <div class="filters"><input type="search" id="q" placeholder="Filter by tag, serial, user, email or ticket…" value="${esc(S.q)}" aria-label="Filter assets">
    <select id="fType" aria-label="Type"><option value="">All types</option>${TYPES_VIEW.map((t) => `<option ${S.fType === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
    <select id="fStatus" aria-label="Status"><option value="">All statuses</option>${ST.map((s) => `<option ${S.fStatus === s ? "selected" : ""}>${s}</option>`).join("")}</select>
    <button class="btn p" data-addasset>Add asset</button></div>
   <div class="count">${Fd.length.toLocaleString()} devices${Fd.length > sh.length ? ` · showing first ${sh.length}` : ""}</div>
   <div class="scroll"><table class="dgrid"><thead><tr>${cols.map((c) => c.head).join("")}</tr></thead><tbody>
    ${sh.map((a) => `<tr tabindex="0" data-asset="${a.id}">${cols.map((c) => c.cell(a)).join("")}</tr>`).join("")}</tbody></table></div>
   ${Fd.length > sh.length ? `<div><button class="btn" id="more">Show ${Math.min(100, Fd.length - sh.length)} more</button></div>` : ""}</section>`;
  }
  // ---------- People ----------
  function allPeople() {
    const map = new Map(people.map((p) => [personKey(p), p]));
    assets.forEach((a) => { if ((a.person_email || a.person_name) && a.status !== "Decommissioned") { const k = a.person_email ? a.person_email.toLowerCase() : "n:" + (a.person_name || "").toLowerCase(); if (!map.has(k)) map.set(k, { name: a.person_name || a.person_email, email: a.person_email || "", entity: a.entity, virtual: true }); } });
    return [...map.values()];
  }
  function peopleView() {
    const q = S.q.trim().toLowerCase(); const AP = allPeople(); const withDev = userKeys();
    const noDev = AP.filter((p) => !withDev.has(personKey(p)));
    const P = AP.filter((p) => (!S.pNoDev || !withDev.has(personKey(p))) && (S.ent === "All" || p.entity === S.ent) && (!q || [p.name, p.email, ...assetsOfPerson(p).map((a) => a.tag)].join(" ").toLowerCase().includes(q))).sort((x, y) => (x.name || "").localeCompare(y.name || ""));
    if (!S.person || !P.some((x) => personKey(x) === S.person)) S.person = P[0] ? personKey(P[0]) : null;
    const p = P.find((x) => personKey(x) === S.person); const kit = p ? assetsOfPerson(p) : [];
    return `<div><h1>People</h1><div class="sub">Search by email, name or hostname to see what someone has right now. <b>${POL.users.toLocaleString()}</b> people have a device assigned (this is the Company users number used for stock targets).</div></div>
  <div class="pgrid"><section class="card" style="display:grid;gap:10px"><input type="search" id="q" placeholder="Email, name or hostname…" value="${esc(S.q)}" aria-label="Search people" style="font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:var(--soft);color:var(--fg)"><div class="count">${S.pNoDev ? `Showing ${P.length} without a device · <button class="lnk" data-pnodev="0">show everyone</button>` : `${P.length} people${S.ent === "All" && !q ? ` · ${(AP.length - noDev.length).toLocaleString()} with a device · <button class="lnk" data-pnodev="1" title="People with nothing assigned right now: leavers, devices lost, disabled or in recovery, or duplicate records">${noDev.length} without</button>` : ""}`}</div>
   <div class="plist">${P.slice(0, 120).map((x) => `<button data-person="${esc(personKey(x))}" aria-current="${personKey(x) === S.person}"><span>${esc(x.name)}</span><small>${esc(x.email || "no email on file")}</small></button>`).join("")}</div></section>
   <section class="card personcard" style="display:grid;gap:16px;align-content:start">${p ? `<div class="who"><div class="av">${esc((p.name || "?").split(/\s+/).map((s) => s[0]).join("").slice(0, 2).toUpperCase())}</div><div style="flex:1;min-width:0"><div style="font-size:20px;font-weight:800">${esc(p.name)}</div><div class="mono mut" style="color:var(--mut)">${esc(p.email)}</div><div class="mut" style="font-size:13px;color:var(--mut)">${[p.entity, p.department, p.location, p.work_mode].filter(Boolean).map(esc).join(" · ")}</div></div>
     <div class="acts"><button class="btn p" data-assignto="${esc(personKey(p))}">Assign device</button><button class="btn d" data-offboard="${esc(personKey(p))}">Offboard</button></div></div>
    <div><p class="sect">Currently assigned · ${kit.length} devices</p><div class="kit">${kit.map((a) => `<button class="k" data-asset="${a.id}">${ic(a.type)}<b>${esc(a.type)}</b><span class="tag" style="justify-self:start">${esc(a.tag || "—")}</span><span class="mut" style="font-size:12px;color:var(--mut)">SN <span class="mono">${esc(a.serial)}</span>${a.since ? " · since " + fmt(a.since) : ""} · ${esc(a.status)}</span></button>`).join("") || '<p class="mut" style="color:var(--mut)">Nothing assigned.</p>'}</div></div>` : "<p>No match.</p>"}</section></div>`;
  }
  // ---------- Scan ----------
  function scanView() {
    const last = S.scans[0];
    const box = !last ? "" : last.res === "ok" ? ["--ok", "--ok-s", "✓", `${last.a.type} · ${last.a.entity} · ${last.msg}`] : last.res === "dup" ? ["--warn", "--warn-s", "!", "Already scanned in this session. No change made."] : ["--bad", "--bad-s", "?", "Unknown tag. Press N to add it as a new asset."];
    const A = assets.filter(inE);
    return `<div style="display:flex;gap:16px;align-items:end;justify-content:space-between;flex-wrap:wrap"><div><h1>Scan in / out</h1><div class="sub">Use a USB barcode scanner or type a tag and press Enter.</div></div>
   <div class="mode" role="group" aria-label="Scan mode">${["Receive", "Assign", "Return", "Audit", "Details"].map((m) => `<button data-mode="${m}" aria-pressed="${S.mode === m}">${m}</button>`).join("")}</div></div>
  <div class="ctx"><span>Entity <b>${S.ent === "All" ? "as recorded" : esc(S.ent)}</b></span><span>Signed in <b>${esc(me)}</b></span><span>This session <b>${S.session} scanned</b></span></div>
  <div class="scanwrap"><div style="display:grid;gap:14px;min-width:0">
   <div class="scanbox"><label for="scan">${S.mode} · scan a barcode or type a tag</label><input id="scan" placeholder="INFXHOU-LP-…" autocomplete="off"><div style="font-size:13px;color:var(--mut)">${{ Receive: "Marks each device In Stock.", Assign: "Collects devices, then pick the person to give them to.", Return: "Marks each device returned and In Stock.", Audit: "Confirms the device is on site. Nothing else changes.", Details: "Opens the scanned asset's fields so you can enter or correct them. A tag that isn't in the app yet opens a new asset form with the tag filled in." }[S.mode]} Green = done, amber = already scanned, red = unknown tag.</div></div>
   ${last ? `<div class="last" style="background:var(${box[1]});border-color:var(${box[0]})"><div class="ic" style="background:var(${box[0]})">${box[2]}</div><div style="min-width:0"><div class="tg">${esc(last.a.tag || last.a.serial)}</div><div>${esc(box[3])}</div></div><div style="display:flex;gap:12px;align-items:center">${last.res === "ok" ? `<button class="btn" data-sd="${last.a.id}">Enter details</button>` : last.res === "bad" ? `<button class="btn p" data-addtag="${esc(last.a.tag)}">Add new asset</button>` : ""}<div class="n">${S.session}</div></div></div>` : ""}
   ${S.mode === "Assign" && S.scans.some((s) => s.res === "ok") ? `<div class="card" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><span>${S.scans.filter((s) => s.res === "ok").length} device(s) ready.</span><button class="btn p" id="assignScanned">Assign to a person</button></div>` : ""}
   <section class="card"><h2>Scan list</h2><div class="scroll"><table class="clist"><thead><tr><th>Time</th><th>Tag</th><th>Type</th><th>Entity</th><th>Result</th><th></th></tr></thead><tbody>
    ${S.scans.length ? S.scans.slice(0, 15).map((s) => { const c = s.res === "ok" ? "--ok" : s.res === "dup" ? "--warn" : "--bad"; return `<tr><td class="time">${s.time}</td><td><span class="tag">${esc(s.a.tag || s.a.serial)}</span></td><td>${esc(s.a.type || "—")}</td><td>${esc(s.a.entity || "—")}</td><td><span class="res" style="color:var(${c})">${s.res === "ok" ? s.label : s.res === "dup" ? "Duplicate scan" : "Unknown tag"}</span></td><td><button class="btn" data-unscan="${s.id}" title="${s.res === "ok" && s.before ? "Remove and undo this scan" : "Remove from the list"}" aria-label="Delete scan of ${esc(s.a.tag || s.a.serial)}">Delete</button></td></tr>`; }).join("") : '<tr><td colspan="6" style="color:var(--mut);padding:18px 10px">No scans yet in this session. Scanned devices will list here.</td></tr>'}</tbody></table></div></section>
  </div>
  <section class="card"><h2>Today's queue</h2>${workList(A)}</section></div>`;
  }
  // ---------- Export ----------
  function exportView() {
    const hdr = [["Asset Type", "y"], ["Asset Type 1", "y"], ["Asset Tag / Hostname", "y"], ["Serial number", "y"], ["Duplicate Sr No.", "r"], ["MAC Address", "r"], ["Asset Tag / Hostname For Monitor No. 1", "y"], ["Monitor Serial Number - No. 1", "y"], ["Asset Tag / Hostname For Monitor No. 2", "y"], ["Monitor Serial Number - No. 2", "y"], ["Asset Tag / Hostname For Monitor No. 3", "y"], ["Monitor Serial Number - No. 3", "y"], ["Asset Status", "y"], ["In Office / WFH-OOO (Out Of Office)", "y"], ["Workstation", "y"], ["Location", "y"], ["…22 more columns", "y"], ["Company Name (For Laptop) ", "g"], ["Projects", "g"], ["Service Desk Ticket", "y"]];
    const rows = assets.filter((a) => inE(a) && !a.parent_tag).sort((x, y) => (x.row_no || 1e9) - (y.row_no || 1e9)).slice(0, 10).map((a) => { const m = kidsOf(a).filter((k) => k.status !== "Decommissioned").sort((u, w) => (u.monitor_slot || 9) - (w.monitor_slot || 9)); const mm = (i) => (m[i] ? [m[i].tag, m[i].serial] : ["N/A", "N/A"]); const x = a.xl || []; return [a.type, x[1] || a.type, a.tag, a.serial, 1, a.mac || "", ...mm(0), ...mm(1), ...mm(2), a.status, (a.p && a.p.work_mode) || x[13] || "", a.type, (a.p && a.p.location) || x[15] || "", "…", x[28] || a.entity, x[34] || a.entity, a.ticket || ""]; });
    return `<div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:end"><div><h1>Export to Excel</h1><div class="sub">Builds All_Region_Asset_Report.xlsx in your exact layout: 3 tabs, 38 columns (the last one is the service desk ticket), same header colors. Includes every entity.</div></div><button class="btn p" id="dl">Download .xlsx</button></div>
  <section class="card"><div class="scroll"><table class="xl"><thead><tr>${hdr.map(([h, c]) => `<th class="${c}">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
  <p class="count" style="margin:12px 0 0">Preview of the first rows of the US Master Inventory tab. Linked monitors are placed back into the Monitor No. 1–3 columns. The two summary tabs are written with live counts. Rows you haven't changed in the app come out exactly as they were in your sheet.</p></section>`;
  }
  async function download() {
    const btn = $("dl"); if (btn) { btn.disabled = true; btn.textContent = "Building…"; }
    try {
      const ExcelJS = await loadExcel();
      const wb = await buildWorkbook(ExcelJS, { assets, peopleByEmail: personByEmail });
      const buf = await wb.xlsx.writeBuffer();
      const d = new Date(); const name = `All_Region_Asset_Report - ${d.getDate()}-${d.toLocaleString("en-US", { month: "short" })}-${String(d.getFullYear()).slice(2)}.xlsx`;
      const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(`Downloaded ${name}`);
    } catch (e) { console.error(e); toast("Export failed: " + (e.message || e)); }
    finally { if (btn) { btn.disabled = false; btn.textContent = "Download .xlsx"; } }
  }
  // ---------- Settings ----------
  const SKINS = { A: ["Polaris workspace", "Left menu, dense tables, heat-shaded summary. Matches the ITSM portal.", '<div style="display:grid;grid-template-columns:28% 1fr;height:100%"><div style="background:#032d42;padding:8px;display:grid;gap:5px;align-content:start"><i style="height:5px;background:#62d2a2;border-radius:2px;width:60%"></i><i style="height:4px;background:#2b5870;border-radius:2px"></i><i style="height:4px;background:#2b5870;border-radius:2px"></i><i style="height:4px;background:#2b5870;border-radius:2px"></i></div><div style="background:#f4f6f8;padding:8px;display:grid;gap:5px;align-content:start"><i style="height:8px;background:#fff;border:1px solid #e1e6ec"></i><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:3px"><i style="height:18px;background:#fff;border:1px solid #e1e6ec"></i><i style="height:18px;background:#fff;border:1px solid #e1e6ec"></i><i style="height:18px;background:#fff;border:1px solid #e1e6ec"></i><i style="height:18px;background:#fff;border:1px solid #e1e6ec"></i></div><i style="height:44px;background:linear-gradient(90deg,#cfe9e7 0 30%,#fff 30% 60%,#fdecd9 60%);border:1px solid #e1e6ec"></i></div></div>'],
    B: ["Entity board", "Top tabs, big rounded tiles per entity, red LOW tiles. Best for leadership.", '<div style="background:#f5f6f1;height:100%;padding:8px;display:grid;gap:6px;align-content:start"><div style="display:flex;gap:4px"><i style="height:8px;width:24px;background:#14231c;border-radius:4px"></i><i style="height:8px;width:18px;background:#e1e5dc;border-radius:4px"></i><i style="height:8px;width:18px;background:#e1e5dc;border-radius:4px"></i></div><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px">' + '<div style="background:#fff;border-radius:8px;padding:4px;display:grid;gap:3px"><i style="height:8px;width:60%;background:#14231c;border-radius:2px"></i><i style="height:4px;background:#0f6b4f;border-radius:2px"></i><div style="display:grid;grid-template-columns:1fr 1fr;gap:2px"><i style="height:10px;background:#f1f3ec;border-radius:3px"></i><i style="height:10px;background:#fdeae6;border-radius:3px"></i><i style="height:10px;background:#f1f3ec;border-radius:3px"></i><i style="height:10px;background:#f1f3ec;border-radius:3px"></i></div></div>'.repeat(4) + "</div></div>"],
    C: ["Scan workbench", "Dark, condensed, scanner-first with status lanes and a task queue.", '<div style="background:#16181c;height:100%;padding:8px;display:grid;gap:6px;align-content:start"><div style="display:flex;gap:4px"><i style="height:8px;width:22px;background:#ffd23f;border-radius:2px"></i><i style="height:8px;width:18px;background:#272b33;border-radius:2px"></i><i style="height:8px;width:18px;background:#272b33;border-radius:2px"></i></div><i style="height:18px;border:2px solid #ffd23f;border-radius:4px"></i><div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px"><i style="height:12px;background:#1f2228;border-top:2px solid #3ddc84"></i><i style="height:12px;background:#1f2228;border-top:2px solid #6fa8ff"></i><i style="height:12px;background:#1f2228;border-top:2px solid #ffb020"></i><i style="height:12px;background:#1f2228;border-top:2px solid #ff8a50"></i><i style="height:12px;background:#1f2228;border-top:2px solid #ff5c5c"></i><i style="height:12px;background:#1f2228;border-top:2px solid #b48cff"></i><i style="height:12px;background:#1f2228;border-top:2px solid #6b717c"></i></div><i style="height:30px;background:repeating-linear-gradient(#1f2228 0 6px,#343944 6px 7px)"></i></div>'] };
  function adminView() {
    const imp = S.importing; const dis = isAdmin ? "" : "disabled";
    const importCard = `<section class="card"><h2>Import from Excel</h2>${imp ? `<div style="display:grid;gap:8px"><div>${esc(imp.msg)}</div><div class="progress"><i style="width:${imp.pct}%"></i></div></div>` : `<p class="count" style="margin:-6px 0 12px">Load the All_Region_Asset_Report workbook (US Master Inventory tab). Each laptop or desktop's monitors become their own devices, and each device's entity comes from Projects, or Company when Projects is blank.${assets.length ? ` <b>${assets.length.toLocaleString()} devices are already loaded</b>, so importing again replaces all devices and people with the file's contents.` : ""}</p>
      ${isAdmin ? `<div class="filters"><input type="file" id="xlfile" accept=".xlsx" aria-label="Excel file">${assets.length ? '<label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" id="xlreplace"> Replace everything that is loaded now</label>' : ""}<button class="btn p" id="xlimport">Import</button></div>` : '<p class="count">Only admins can import.</p>'}`}</section>`;
    return `<div><h1>Settings</h1><div class="sub">${isAdmin ? "Your design and theme are just for you. Everything else here applies to everyone on the IT team." : "Pick your own design and theme below. The rest is view only; ask an admin to change it."}</div></div>
  <section class="card"><h2>Your design and theme</h2><p class="count" style="margin:-6px 0 14px">Everyone picks their own; your choice doesn't change what others see. Data, pages and the Excel export stay the same in every design.</p>
   <div class="skins" role="radiogroup" aria-label="Your app design">${Object.entries(SKINS).map(([k, [n, d, pv]]) => `<button class="skin" role="radio" aria-checked="${S.skin === k}" data-skin="${k}"><div class="pv">${pv}</div><div class="nm">${k} · ${n}${S.skin === k ? "<em>Yours</em>" : ""}</div><p>${d}</p></button>`).join("")}</div>
   <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:14px"><span class="count">Light or dark</span><div class="mode" role="group" aria-label="Light or dark">${[["auto", "Match my computer"], ["light", "Light"], ["dark", "Dark"]].map(([k, l]) => `<button data-themepick="${k}" aria-pressed="${PREF.theme === k}">${l}</button>`).join("")}</div><span class="count">${S.skin === "B" ? "Design B always uses its light look; pick A for dark." : S.skin === "C" ? "Design C always uses its dark look." : ""}</span></div>
   ${isAdmin ? `<p class="count" style="margin:12px 0 0">Team default, for anyone who hasn't picked a design: <b>${S.teamSkin} · ${SKINS[S.teamSkin][0]}</b>${S.skin !== S.teamSkin ? ` · <button class="lnk" data-teamskin="${S.skin}">Make ${S.skin} the team default</button>` : ""}</p>` : ""}</section>
  ${importCard}
  <div class="two"><section class="card"><h2>Stock targets and alerts</h2><p class="count" style="margin:-6px 0 12px">Stock is company-wide. By default, Target = ${POL.buffer}% of users × what each user needs, and the alert fires when ${POL.alertPct}% of the target has been used. Type your own Target or Alert at for any device type to override it. It saves as soon as you leave the box; clear the box to go back to the default.</p>
   <form id="polf" style="display:grid;gap:12px"><div class="filters"><span class="count" title="Counted automatically: everyone with at least one device assigned. It goes up and down as you assign and recover devices.">Company users <b style="color:var(--fg);font-size:15px">${POL.users.toLocaleString()}</b> <a href="#people">(from People, automatic)</a></span><label class="count" for="pb">Keep in stock (% of users) <input class="minin" id="pb" type="number" min="0" max="100" step="any" value="${POL.buffer}" ${dis}></label><label class="count" for="pa">Alert when used (%) <input class="minin" id="pa" type="number" min="1" max="100" value="${POL.alertPct}" ${dis}></label></div>
   <div class="scroll"><table class="mins"><thead><tr><th>Device type</th><th>Per user</th><th>Target</th><th>Alert at</th><th>In stock</th></tr></thead><tbody>${TYPES.map((t) => `<tr><td>${esc(t)}</td><td><input class="minin" type="number" min="0" step="1" data-pu="${esc(t)}" value="${POL.perUser[t] || 0}" aria-label="${esc(t)} per user" ${dis}></td><td><input class="minin${ovr(t).target != null ? " ovr" : ""}" type="number" min="0" step="1" data-tg="${esc(t)}" value="${ovr(t).target != null ? ovr(t).target : ""}" placeholder="${calcTarget(t) || "—"}" aria-label="${esc(t)} target" title="Default ${calcTarget(t)}" ${dis}></td><td><input class="minin${ovr(t).alert != null ? " ovr" : ""}" type="number" min="0" step="1" data-al="${esc(t)}" value="${ovr(t).alert != null ? ovr(t).alert : ""}" placeholder="${target(t) ? calcAlert(target(t)) : "—"}" aria-label="${esc(t)} alert at" title="Default ${calcAlert(target(t))}" ${dis}></td><td style="${isLow(t) ? "color:var(--bad);font-weight:800" : ""}">${stockOf(t)}${target(t) ? ` <span class="count" style="font-weight:400">/ ${target(t)}</span>` : ""}</td></tr>`).join("")}</tbody></table></div>
   <p class="count" style="margin:0">Grey numbers are the defaults from the rule above. A number you type (shown in bold) is used instead.</p>
   <label class="count" for="pe" style="display:grid;gap:4px">Email alerts to (comma-separated)<input id="pe" class="minin" style="width:100%;text-align:left" value="${esc(POL.emails.join(", "))}" placeholder="${esc((user && user.email) || "it@infinx.com")}" ${dis}></label>
   ${isAdmin ? '<div><button class="btn p" type="submit">Save stock policy</button></div>' : ""}</form></section>
  <section class="card"><h2>Lists</h2><dl class="kv"><dt>Entities</dt><dd><div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">${ENT.map((e) => `<span class="pill" style="background:var(--acc-s);color:var(--fg)">${esc(e)}</span>`).join("")}</div>${isAdmin ? '<div style="display:flex;gap:6px;flex-wrap:wrap"><input id="newEnt" class="minin" style="width:auto;flex:1 1 140px;text-align:left" placeholder="e.g. Medistreams" aria-label="New entity name"><button class="btn p" id="addEnt">Add entity</button></div>' : ""}</dd>
   <dt>Device types</dt><dd><div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">${TYPES.map((t) => `<span class="pill" style="background:var(--acc-s);color:var(--fg)">${esc(t)}</span>`).join("")}</div>${isAdmin ? '<div style="display:flex;gap:6px;flex-wrap:wrap"><input id="newType" class="minin" style="width:auto;flex:1 1 140px;text-align:left" placeholder="e.g. Camera, Dock, Keyboard" aria-label="New device type"><button class="btn p" id="addType">Add device type</button></div>' : ""}</dd>
   <dt>Statuses</dt><dd>${ST.join(", ")}</dd></dl><p class="count" style="margin:12px 0 0">Each list is editable here, so new values never need a code change.</p></section></div>
  <section class="card" style="margin-top:16px"><h2>Shipping and recovery reminders</h2><p class="count" style="margin:-6px 0 12px">Every morning at 8 AM Eastern, an email goes out the day before a shipment's expected delivery or a recovery's return due date, and again once that date has passed without it being marked delivered or recovered. Each reminder is sent once.</p>
   <form id="remf" style="display:grid;gap:10px"><label class="count" for="re" style="display:grid;gap:4px">Send reminders to (comma-separated)<input id="re" class="minin" style="width:100%;text-align:left" value="${esc((POL.shipEmails || []).join(", "))}" placeholder="${esc((user && user.email) || "it@infinx.com")}" ${dis}></label><label class="count" for="ra" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="ra" ${POL.shipAssigner !== false ? "checked" : ""} ${dis}> Also email the person who assigned the shipment</label><p class="count" style="margin:0">If nobody is listed and the person who assigned it can't be found, the app's admins get the reminder.</p>${isAdmin ? '<div><button class="btn p" type="submit">Save reminders</button></div>' : ""}</form></section>`;
  }
  async function runImport() {
    const f = $("xlfile") && $("xlfile").files[0]; if (!f) { toast("Choose the Excel file first"); return; }
    if (assets.length && !($("xlreplace") && $("xlreplace").checked)) { toast("Tick 'Replace everything that is loaded now' to import again"); return; }
    const step = (msg, pct) => { S.importing = { msg, pct }; if (cur() === "admin") render(); };
    try {
      step("Reading the workbook…", 3);
      const ExcelJS = await loadExcel();
      const parsed = await parseWorkbook(ExcelJS, await f.arrayBuffer());
      if (!parsed.assets.length) throw new Error("The spreadsheet has no assets. Nothing was replaced.");
      const tags = new Set(), duplicates = [];
      for (const a of parsed.assets) if (a.tag) {
        const tag = a.tag.toLowerCase();
        if (tags.has(tag)) duplicates.push(a.tag); else tags.add(tag);
      }
      const summary = `Import preview:\n${parsed.assets.length} devices\n${parsed.people.length} people\n${parsed.stats.skipped} skipped rows\n${duplicates.length} repeated tags${duplicates.length ? ": " + duplicates.slice(0, 10).join(", ") : ""}\n\nExisting assets and people will be replaced. A database backup will be created first. Continue?`;
      if (!window.confirm(summary)) { S.importing = null; render(); return; }
      step("Backing up and replacing inventory safely…", 20);
      const result = await db.replaceInventory({ assets: parsed.assets, people: parsed.people });
      // make sure entities seen in the file appear in Settings
      const seen = [...new Set(parsed.assets.map((a) => a.entity))].filter((e) => e !== "Unassigned" && !ENT.includes(e));
      if (seen.length && isAdmin) { ENT.push(...seen); seen.forEach((e) => { MINS[e] = MINS[e] || {}; TYPES.forEach((t) => (MINS[e][t] = MINS[e][t] ?? (DEFAULT_MIN[t] ?? 0))); }); }
      if (isAdmin) await saveSettings({});
      S.importing = null; synth = null;
      step("Reloading…", 100); await load(); S.importing = null; render();
      toast(`Imported ${parsed.assets.length.toLocaleString()} devices and ${parsed.people.length.toLocaleString()} people`);
      const report = cleanupReport(result && result.cleanup);
      if (report) window.alert(`Import finished.\n\n${report}`);
    } catch (e) { console.error(e); S.importing = null; render(); toast("Import stopped: " + (e.message || e)); }
  }

  // ---------- Help (chatbot grounded in the app guide) ----------
  const H = { msgs: [{ who: "bot", text: "Hi! I can walk you through anything in Asset Inventory, step by step. Ask a question below or pick a guide on the right." }], busy: false };
  function countsText() {
    const lines = [];
    ENT_VIEW.forEach((e) => TYPES_VIEW.forEach((t) => { const c = {}; assets.forEach((a) => { if (a.entity === e && a.type === t) c[a.status] = (c[a.status] || 0) + 1; }); const parts = Object.entries(c).map(([s, n]) => `${s} ${n}`); if (parts.length) lines.push(`${e} · ${t}: ${parts.join(", ")}`); }));
    return lines.join("\n") || "(no devices loaded yet)";
  }
  const pageName = (k) => (PAGES[k] || k).replace(/ \(.*\)$/, "");
  function botHtml(m) {
    if (m.who === "me") return `<div class="hm me"><div class="hb">${esc(m.text)}</div></div>`;
    return `<div class="hm bot"><div class="hb">${esc(m.text)}${m.steps && m.steps.length ? `<ol class="hsteps">${m.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}${m.tip ? `<div class="htip">${esc(m.tip)}</div>` : ""}${m.page && PAGES[m.page] && m.page !== "help" ? `<button class="btn p hgo" data-goto="${m.page}">Take me there › ${esc(pageName(m.page))}</button>` : ""}${m.chips ? `<div class="hchips">${m.chips.map((c) => `<button class="chip" data-ask="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}</div></div>`;
  }
  function helpView() {
    return `<style>.hgrid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:16px;align-items:start}@media (max-width:1000px){.hgrid{grid-template-columns:minmax(0,1fr)}}
  .chat{display:grid;grid-template-rows:auto auto;gap:12px}.msgs{display:grid;gap:12px;max-height:62vh;overflow:auto;padding:4px 2px}.hm{display:flex}.hm.me{justify-content:flex-end}.hb{max-width:85%;padding:12px 14px;border-radius:12px;background:var(--soft);line-height:1.5;display:grid;gap:8px}.hm.me .hb{background:var(--acc);color:var(--acc-fg)}
  .hsteps{margin:0;padding-left:22px;display:grid;gap:6px;list-style:decimal}.hsteps li{padding-left:4px}.htip{font-size:13px;color:var(--mut);border-left:3px solid var(--acc);padding-left:10px}.hgo{justify-self:start}
  .hchips{display:flex;flex-wrap:wrap;gap:6px}.chip{font:inherit;font-size:13px;border:1px solid var(--line);background:var(--surf);color:var(--fg);border-radius:999px;padding:6px 12px;cursor:pointer;text-align:left}.chip:hover{border-color:var(--acc)}
  .hform{display:flex;gap:8px}.hform input{flex:1;min-width:0;font:inherit;color:var(--fg);background:var(--surf);border:1px solid var(--line);border-radius:var(--rb);padding:10px 14px}
  .glist{display:grid;gap:2px;max-height:62vh;overflow:auto}.glist button{all:unset;cursor:pointer;padding:8px 10px;border-radius:6px}.glist button:hover{background:var(--soft)}.glist button:focus-visible{outline:2px solid var(--acc)}
  .typing{color:var(--mut);font-size:13px}</style>
  <div><h1>Help</h1><div class="sub">Ask how to do anything in Asset Inventory. Answers come only from this app's guide and your live counts.</div></div>
  <div class="hgrid"><section class="card chat"><div class="msgs" id="msgs">${H.msgs.map(botHtml).join("")}${H.busy ? '<div class="typing">Looking that up…</div>' : ""}</div>
   ${H.msgs.length < 2 ? `<div class="hchips">${SUGGESTED.map((c) => `<button class="chip" data-ask="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}
   <form id="hf" class="hform"><input id="hq" placeholder="Ask a question, e.g. How do I return a laptop?" autocomplete="off" aria-label="Ask Help a question" ${H.busy ? "disabled" : ""}><button class="btn p" type="submit" ${H.busy ? "disabled" : ""}>Ask</button></form></section>
   <section class="card"><h2>Guides</h2><div class="glist">${GUIDE.map((t) => `<button data-guide="${t.id}">${esc(t.title)}</button>`).join("")}</div></section></div>`;
  }
  function scrollChat() { const m = root.querySelector("#msgs"); if (m) m.scrollTop = m.scrollHeight; }
  function showHelp() { render(); scrollChat(); root.querySelector("#hq")?.focus(); }
  async function askHelp(q) {
    q = (q || "").trim(); if (!q || H.busy) return;
    const history = H.msgs.slice(-6).map((m) => ({ who: m.who, text: m.text + (m.steps ? " " + m.steps.join(" ") : "") }));
    H.msgs.push({ who: "me", text: q }); H.busy = true; showHelp();
    let r = null;
    if (askAI) {
      try {
        const prompt = buildPrompt({ question: q, history, context: { skin: S.skin, role: isAdmin ? "admin" : "user (not admin)", page: pageName(S.lastPage || "overview"), counts: countsText() } });
        const out = await askAI(prompt, RESPONSE_SCHEMA);
        if (out && typeof out === "object" && typeof out.answer === "string") r = out;
      } catch (e) { console.error(e); }
    }
    if (!r) r = localAnswer(q);
    if (!r) H.msgs.push({ who: "bot", text: "I couldn't find that in the app guide. Try asking how to do something in the app, or pick one of these:", chips: SUGGESTED.slice(0, 4) });
    else if (!r.in_scope) H.msgs.push({ who: "bot", text: OUT_OF_SCOPE, chips: SUGGESTED.slice(0, 3) });
    else H.msgs.push({ who: "bot", text: r.answer, steps: (r.steps || []).filter(Boolean), page: r.page || "", tip: r.tip || "" });
    H.busy = false; showHelp();
  }
  function showGuide(id) { const t = GUIDE.find((x) => x.id === id); if (!t) return; H.msgs.push({ who: "me", text: t.title }); H.msgs.push({ who: "bot", text: t.title + ":", steps: t.steps, page: t.page, tip: t.notes }); showHelp(); }

  // ---------- side panel ----------
  const ACTS = { "In Stock": [["assign", "Assign", "p"], ["repair", "Send to repair"], ["disable", "Disable"], ["decom", "Decommission", "d"]], "Allocated": [["return", "Return to stock", "p"], ["ship", "Shipping / tracking"], ["assign", "Reassign"], ["unret", "Recovery pending"], ["repair", "Send to repair"], ["lost", "Mark lost"], ["disable", "Disable"]], "Under Repair": [["return", "Back to stock", "p"], ["decom", "Decommission", "d"]], "Lost": [["return", "Found · back to stock", "p"], ["decom", "Write off", "d"]], "Unreturned": [["return", "Recovered", "p"], ["rec", "Recovery / tracking"], ["lost", "Mark lost"]], "Disabled": [["return", "Re-enable", "p"], ["decom", "Decommission", "d"]], "Decommissioned": [] };
  const emailList = () => `<datalist id="emails">${allPeople().filter((p) => p.email).slice(0, 2000).map((p) => `<option value="${esc(p.email)}">${esc(p.name)}</option>`).join("")}</datalist>`;
  async function history(a) {
    if (!a._hist) { try { a._hist = await db.AssetEvent.filter({ asset_id: a.id, action: { $nin: AUDIT_ACTIONS } }, "created_date", 200); } catch (e) { a._hist = []; } }
    const h = a._hist.map((e) => ({ d: new Date(e.at || e.created_date), t: evText(e), by: e.by || userName(e.created_by_id) }));
    const base = [{ d: null, t: a.row_no ? `Imported from All_Region_Asset_Report (sheet row ${a.row_no})` : "Added in the app", by: "IT" }];
    if (a.row_no && a.since && (a.person_name || a.person_email)) base.push({ d: toDate(a.since), t: `Assigned to ${a.person_name || a.person_email}`, by: a.ticket ? "IT · ticket " + a.ticket : "IT" });
    return base.concat(h).reverse();
  }
  async function panel(id, mode) {
    openId = id; const a = byId.get(id); if (!a) return; const kids = kidsOf(a), par = a._parent; const need = ["disable", "decom", "lost", "repair", "unret"].includes(mode);
    const hist = await history(a);
    layer.innerHTML = `<div class="scrim" data-close></div><aside class="panel" role="dialog" aria-modal="true" aria-label="${esc(a.tag || a.serial)}">
  <div class="ph"><div style="flex:1;display:grid;gap:6px"><span class="tag" style="justify-self:start;font-size:14px">${esc(a.tag || "No tag")}</span><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${pill(a.status)}<span style="color:var(--mut);font-size:13px">${esc(a.type)}${a.model ? " · " + esc(a.model) : ""}</span></div></div><button class="btn" data-close aria-label="Close">Close</button></div>
  <div class="pb"><div><p class="sect">Actions</p><div class="acts">${(ACTS[a.status] || []).map(([k, l, c]) => `<button class="btn ${c || ""}" data-do="${k}">${l}</button>`).join("")}<button class="btn" data-do="edit">Edit details</button></div></div>
   ${mode ? `<form class="form" id="af" data-mode="${mode}">${mode === "assign" ? `<label for="fp">Assign to (email)<input id="fp" list="emails" placeholder="name@infinx.com" autocomplete="off" required>${emailList()}</label><label for="fn">Name (only for someone new)<input id="fn" placeholder="First Last"></label><label for="ft">Service desk ticket<input id="ft"></label><label for="ff">Signed allocation form<select id="ff"><option>Pending</option><option>Signed</option><option>Not Available</option></select></label>${shipFields()}<p class="count" style="margin:0">Assigned date (${fmt(today())}) and assigned by (${esc(me)}) are recorded automatically.</p>${kids.length ? `<p class="count" style="margin:0">The ${kids.length} linked monitor(s) go with it.</p>` : ""}` : ""}${mode === "ship" ? shipFields(a) : ""}${mode === "unret" || mode === "rec" ? recFields(a, mode === "unret") : ""}${mode === "edit" ? `<label for="e-tag">Asset tag / hostname<input id="e-tag" value="${esc(a.tag)}"></label><label for="e-ser">Serial number<input id="e-ser" value="${esc(a.serial)}"></label><label for="e-type">Device type<select id="e-type">${TYPES_VIEW.map((t) => `<option ${t === a.type ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label><label for="e-ent">Entity<select id="e-ent">${[...new Set([...ENT_VIEW, a.entity])].map((x) => `<option ${x === a.entity ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label><label for="e-model">Make / model<input id="e-model" value="${esc(a.model)}"></label><label for="e-mac">MAC address<input id="e-mac" value="${esc(a.mac)}"></label><label for="e-cond">Condition<input id="e-cond" value="${esc(a.condition)}" placeholder="New, Used, Ramp-up"></label><label for="e-ticket">Service desk ticket number<input id="e-ticket" value="${esc(a.ticket)}" placeholder="Enter ticket number" autocomplete="off"></label><label for="e-notes">Notes<input id="e-notes" value="${esc(a.notes)}"></label>` : ""}${mode === "decom" ? `<label for="fw">Data wipe / disposal<select id="fw"><option>Drive wiped, certificate on file</option><option>Drive destroyed, vendor certificate</option><option>Returned to lessor</option></select></label>` : ""}<label for="fr">Reason / note${need ? " (required)" : ""}<textarea id="fr" rows="2"></textarea></label><div class="acts"><button class="btn p" type="submit">Confirm</button><button class="btn" type="button" data-cancel>Cancel</button></div></form>` : ""}
   <div><p class="sect">Assignment</p><dl class="kv">${a.p ? `<dt>User</dt><dd>${esc(a.p.name)}</dd><dt>Email</dt><dd class="mono">${esc(a.p.email)}</dd><dt>Assigned date</dt><dd>${fmt(a.since) || "—"}</dd><dt>Assigned by</dt><dd>${esc(a.assigned_by || "—")}</dd><dt>Service desk ticket</dt><dd>${esc(a.ticket || "—")}</dd>${a.form_status ? `<dt>Allocation form</dt><dd>${esc(a.form_status)}</dd>` : ""}${shipLine(a)}${recLine(a)}${a.p.location ? `<dt>Location</dt><dd>${esc(a.p.location)}${a.p.work_mode ? " · " + esc(a.p.work_mode) : ""}</dd>` : ""}` : "<dt>User</dt><dd>Not assigned</dd>"}</dl></div>
   <div><p class="sect">Device</p><dl class="kv"><dt>Serial</dt><dd class="mono">${esc(a.serial || "—")}</dd>${a.mac ? `<dt>MAC</dt><dd class="mono">${esc(a.mac)}</dd>` : ""}<dt>Entity</dt><dd>${esc(a.entity)}</dd>${a.condition ? `<dt>Condition</dt><dd>${esc(a.condition)}</dd>` : ""}${a.notes ? `<dt>Notes</dt><dd>${esc(a.notes)}</dd>` : ""}</dl></div>
   ${kids.length || par ? `<div><p class="sect">${par ? "Attached to" : "Linked monitors"}</p><div class="acts">${(par ? [par] : kids).map((k) => `<button class="btn" data-asset="${k.id}"><span class="tag">${esc(k.tag || k.serial)}</span></button>`).join("")}</div></div>` : ""}
   <div><p class="sect">History</p><ol class="tl">${hist.map((h) => `<li>${esc(h.t)}<small>${h.d ? fmt(h.d) + " · " : ""}${esc(h.by)}</small></li>`).join("")}</ol></div></div></aside>`;
    (layer.querySelector("#af textarea, #af input, #af select") || layer.querySelector(".panel .btn"))?.focus();
  }
  async function ensurePerson(email, name, entity) {
    email = email.trim().toLowerCase(); let p = personByEmail.get(email);
    if (!p) { p = await safe(() => db.Person.create({ name: name || email, email, entity }), "Couldn't add the person"); people.push(p); personByEmail.set(email, p); }
    return p;
  }
  async function act(a, mode, f) {
    const note = f.fr.value.trim();
    if (["disable", "decom", "lost", "repair", "unret"].includes(mode) && !note) { f.fr.setCustomValidity("Add a reason so the history explains this change."); f.fr.reportValidity(); return false; }
    const move = async (x, fields, action, detail) => { await saveAsset(x, fields); logEvent(x, action, detail); };
    if (mode === "edit") {
      const nv = { tag: f["e-tag"].value.trim(), serial: f["e-ser"].value.trim(), type: f["e-type"].value, entity: f["e-ent"].value, model: f["e-model"].value.trim(), mac: f["e-mac"].value.trim(), condition: f["e-cond"].value.trim(), ticket: f["e-ticket"].value.trim(), notes: f["e-notes"].value.trim() };
      const ch = {}; const desc = [];
      Object.entries(nv).forEach(([k, v]) => { if ((a[k] || "") !== v) { ch[k] = v; desc.push(`${k}: ${a[k] || "—"} → ${v || "—"}`); } });
      if (!desc.length) { toast("Nothing changed"); return false; }
      const oldTag = a.tag; const kids = kidsOf(a);
      await move(a, ch, "Edited", desc.join("; ") + (note ? " — " + note : ""));
      if (ch.tag && oldTag) for (const k of kids) if (!k.parent_row && k.parent_tag === oldTag) await saveAsset(k, { parent_tag: ch.tag });
      synth = null; reindex(); return true;
    }
    if (mode === "ship") {
      const v = shipVals(f); const d = Object.entries(v).filter(([k, x]) => (a[k] || "") !== x).map(([k, x]) => `${k.replace("_", " ")}: ${x || "—"}`);
      if (!d.length) { toast("Nothing changed"); return false; }
      await move(a, v, "Shipping", d.join("; ") + (note ? " — " + note : ""));
      const same = (x) => x !== a && x.status === a.status && (x.person_email || "") === (a.person_email || "");
      const group = new Set([...kidsOf(a).filter(same), ...(a.tracking_number ? assets.filter((x) => same(x) && x.tracking_number === a.tracking_number) : [])]);
      for (const k of group) await saveAsset(k, v);
      synth = null; reindex(); return true;
    }
    if (mode === "rec") {
      const v = recVals(f); const d = Object.entries(v).filter(([k, x]) => (a[k] || "") !== x).map(([k, x]) => `${k.replace("recovery_", "return ")}: ${x || "—"}`);
      if (!d.length) { toast("Nothing changed"); return false; }
      await move(a, v, "Recovery", d.join("; ") + (note ? " — " + note : ""));
      for (const k of kidsOf(a).filter((k) => k.status === "Unreturned" && (k.person_email || "") === (a.person_email || ""))) await saveAsset(k, v);
      synth = null; reindex(); return true;
    }
    if (mode === "unret") {
      if (f.rm && f.rm.value !== "Drop-off at office" && !f.rt.value.trim()) { f.rt.setCustomValidity("Add the return tracking number so the return can be monitored."); f.rt.reportValidity(); return false; }
      const fields = { status: "Unreturned", recovery_requested: today(), ...recVals(f) };
      await move(a, fields, "Unreturned", note);
      for (const k of kidsOf(a).filter((k) => k.status === "Allocated" && (k.person_email || "") === (a.person_email || ""))) await move(k, fields, "Unreturned", `with ${a.tag || a.serial}${note ? " — " + note : ""}`);
      synth = null; reindex(); return true;
    }
    if (mode === "assign") {
      const email = f.fp.value.trim(); if (!/.+@.+\..+/.test(email)) { f.fp.setCustomValidity("Enter the person's email"); f.fp.reportValidity(); return false; }
      const p = await ensurePerson(email, f.fn.value.trim(), a.entity === SHARED ? ENT[0] : a.entity);
      const prev = a.p ? a.p.name : ""; const fields = { status: "Allocated", person_email: p.email, person_name: p.name, since: today(), ticket: f.ft.value.trim(), form_status: f.ff.value, assigned_by: me, carrier: "", tracking_number: "", ship_date: "", expected_delivery: "", delivered_date: "", ...shipVals(f) };
      if (a.entity === SHARED) fields.entity = p.entity && p.entity !== SHARED ? p.entity : (f["nh-ent"] && f["nh-ent"].value) || ENT[0];
      await move(a, fields, "Assigned", `to ${p.name}${prev ? ` (was ${prev})` : ""}${note ? " — " + note : ""}`);
      for (const k of kidsOf(a).filter((k) => k.status !== "Decommissioned")) await move(k, fields, "Assigned", `to ${p.name} with ${a.tag || a.serial}`);
    } else if (mode === "return") {
      const prev = a.p ? a.p.name : ""; const fields = { status: "In Stock", ...CLEAR_ASSIGN };
      await move(a, fields, prev ? "Returned" : "In Stock", `${prev ? "from " + prev + ", " : ""}back in stock${note ? " — " + note : ""}`);
    } else {
      const s = { repair: "Under Repair", lost: "Lost", unret: "Unreturned", disable: "Disabled", decom: "Decommissioned" }[mode];
      const fields = { status: s }; if (s === "Decommissioned") Object.assign(fields, { person_email: "", person_name: "" });
      await move(a, fields, s, s === "Decommissioned" ? `${note} · ${f.fw.value}` : note);
    }
    synth = null; reindex(); return true;
  }
  const shipFields = (a) => `<fieldset class="ship"><legend>Shipping (optional)</legend><div class="ship2"><label for="sc">Carrier<select id="sc">${CARRIERS.map((c) => `<option ${(a && a.carrier ? a.carrier : "UPS") === c ? "selected" : ""}>${c}</option>`).join("")}</select></label><label for="sn">Tracking number<input id="sn" value="${esc((a && a.tracking_number) || "")}" autocomplete="off" placeholder="1Z..."></label><label for="sd">Date shipped<input id="sd" type="date" value="${esc((a && a.ship_date) || "")}"></label><label for="se">Expected delivery<input id="se" type="date" value="${esc((a && a.expected_delivery) || "")}"></label>${a ? `<label for="sv">Delivered on (leave blank while in transit)<input id="sv" type="date" value="${esc(a.delivered_date || "")}"></label>` : ""}</div></fieldset>`;
  const shipVals = (f) => { const n = f.sn ? f.sn.value.trim().toUpperCase() : ""; const c = f.sc ? f.sc.value : ""; return f.sn ? { carrier: n || (f.sd && f.sd.value) ? (guessCarrier(n) && c === "UPS" ? guessCarrier(n) : c) : "", tracking_number: n, ship_date: f.sd ? f.sd.value : "", expected_delivery: f.se ? f.se.value : "", ...(f.sv ? { delivered_date: f.sv.value } : {}) } : {}; };
  const shipLine = (a) => { if (!a.tracking_number && !a.ship_date && !a.expected_delivery) return ""; const u = trackUrl(a.carrier, a.tracking_number); return `<dt>Shipping</dt><dd>${esc(a.carrier || "")}${a.tracking_number ? ` · ${u ? `<a href="${u}" target="_blank" rel="noopener">${esc(a.tracking_number)} ↗</a>` : `<span class="mono">${esc(a.tracking_number)}</span>`}` : ""}</dd>${a.ship_date ? `<dt>Shipped</dt><dd>${fmt(a.ship_date)}</dd>` : ""}${a.expected_delivery ? `<dt>Expected delivery</dt><dd>${fmt(a.expected_delivery)}</dd>` : ""}<dt>Delivery</dt><dd>${a.delivered_date ? `Delivered ${fmt(a.delivered_date)}` : "In transit"}</dd>`; };
  const recFields = (a, fresh) => `<fieldset class="ship"><legend>Recovery details</legend><div class="ship2"><label for="rm">How it comes back<select id="rm">${REC_METHODS.map((m) => `<option ${(!fresh && a.recovery_method ? a.recovery_method : "Prepaid return label") === m ? "selected" : ""}>${m}</option>`).join("")}</select></label><label for="rd">Return due by<input id="rd" type="date" value="${esc(!fresh && a.recovery_due ? a.recovery_due : plusDays(14))}"></label><label for="rc">Return carrier<select id="rc">${CARRIERS.map((c) => `<option ${(!fresh && a.recovery_carrier ? a.recovery_carrier : "UPS") === c ? "selected" : ""}>${c}</option>`).join("")}</select></label><label for="rt">Return tracking number<input id="rt" value="${esc(!fresh ? a.recovery_tracking || "" : "")}" autocomplete="off" placeholder="${fresh ? "Required, e.g. 1Z..." : "1Z..."}"></label></div></fieldset>`;
  const recVals = (f) => { if (!f.rm) return {}; const n = f.rt.value.trim().toUpperCase(); const c = f.rc.value; return { recovery_method: f.rm.value, recovery_due: f.rd.value, recovery_carrier: n ? (guessCarrier(n) && c === "UPS" ? guessCarrier(n) : c) : c, recovery_tracking: n }; };
  const recLine = (a) => { if (a.status !== "Unreturned" || !(a.recovery_requested || a.recovery_due || a.recovery_tracking)) return ""; const u = trackUrl(a.recovery_carrier, a.recovery_tracking); return `<dt>Recovery</dt><dd>${esc(a.recovery_method || "Requested")}${a.recovery_requested ? ` · since ${fmt(a.recovery_requested)}` : ""}</dd>${a.recovery_due ? `<dt>Return due</dt><dd style="${a.recovery_due < today() ? "color:var(--bad);font-weight:700" : ""}">${fmt(a.recovery_due)}</dd>` : ""}${a.recovery_tracking ? `<dt>Return tracking</dt><dd>${esc(a.recovery_carrier || "")} · ${u ? `<a href="${u}" target="_blank" rel="noopener">${esc(a.recovery_tracking)} ↗</a>` : `<span class="mono">${esc(a.recovery_tracking)}</span>`}</dd>` : ""}`; };
  function assignPanel(list, presetEmail, who) {
    const nh = who === "new", untagged = list ? list.filter((a) => !a.tag) : [];
    layer.innerHTML = `<div class="scrim" data-close></div><aside class="panel" role="dialog" aria-modal="true" aria-label="Assign devices"><div class="ph"><div style="flex:1"><b style="font-size:16px">${nh ? "Assign to a new hire" : who === "existing" ? "Assign to a current user" : "Assign " + (list ? list.length + " device(s)" : "a device")}</b><div class="count">${list ? list.map((a) => esc(a.tag || a.serial || a.type + " (no tag)")).join(", ") : "Enter or scan an In Stock tag."}</div></div><button class="btn" data-close>Close</button></div>
  <div class="pb"><form class="form" id="mf">${list ? "" : '<label for="mt">Device tag or serial<input id="mt" required autocomplete="off"></label>'}${nh ? `<label for="fn">New hire's full name<input id="fn" required autocomplete="off"></label><label for="fp">Work email<input id="fp" type="email" required autocomplete="off" placeholder="first.last@infinx.com"></label><label for="nh-ent">Entity<select id="nh-ent">${ENT.map((x) => `<option ${list && list[0] && list[0].entity === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label><label for="nh-dept">Department<input id="nh-dept"></label><label for="nh-title">Job title<input id="nh-title"></label><label for="nh-loc">Location<input id="nh-loc"></label>` : `<label for="fp">${who === "existing" ? "User's email (start typing a name or email)" : "Person's email"}<input id="fp" list="emails" value="${esc(presetEmail || "")}" required autocomplete="off">${emailList()}</label>${who === "existing" ? "" : '<label for="fn">Name (only for someone new)<input id="fn"></label>'}`}${untagged.length === 1 ? `<label for="ftag">Tag / hostname for the ${esc(untagged[0].type.toLowerCase())} (it has none yet)<input id="ftag" autocomplete="off"></label>` : untagged.length > 1 ? `<p class="count" style="margin:0">${untagged.length} of these have no tag yet. You can tag them later from the device.</p>` : ""}<label for="ft">Service desk ticket<input id="ft"></label><label for="ff">Signed allocation form<select id="ff"><option>Pending</option><option>Signed</option><option>Not Available</option></select></label>${shipFields()}<p class="count" style="margin:0">Assigned date (${fmt(today())}) and assigned by (${esc(me)}) are recorded automatically.</p><label for="fr">Note<textarea id="fr" rows="2"></textarea></label><div class="acts"><button class="btn p" type="submit">Assign</button><button class="btn" type="button" data-close>Cancel</button></div></form></div></aside>`;
    layer.querySelector("#mf input")?.focus();
    layer.querySelector("#mf").addEventListener("submit", async (e) => {
      e.preventDefault(); const f = e.target.elements; let targets = list;
      if (!targets) { const v = f.mt.value.trim().toUpperCase(); const a = findTag(v); if (!a) { f.mt.setCustomValidity("No device with that tag or serial"); f.mt.reportValidity(); return; } targets = [a]; }
      const email = f.fp.value.trim().toLowerCase();
      if (who === "existing" && !personByEmail.get(email)) { f.fp.setCustomValidity("No user with that email. Use 'Assign to new hire' for someone new."); f.fp.reportValidity(); return; }
      if (nh) { if (!/.+@.+\..+/.test(email)) { f.fp.setCustomValidity("Enter the work email"); f.fp.reportValidity(); return; } if (!personByEmail.get(email)) { const p = await safe(() => db.Person.create({ name: f.fn.value.trim(), email, entity: f["nh-ent"].value, department: f["nh-dept"].value.trim(), designation: f["nh-title"].value.trim(), location: f["nh-loc"].value.trim() }), "Couldn't add the new hire"); people.push(p); personByEmail.set(email, p); } }
      const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true;
      try {
        if (f.ftag && f.ftag.value.trim()) { const a0 = targets.find((a) => !a.tag); const tg = f.ftag.value.trim().toUpperCase(); await saveAsset(a0, { tag: tg }); logEvent(a0, "Edited", `tag: — → ${tg}`); }
        for (const a of targets) { const fake = { fr: f.fr, fp: f.fp, fn: f.fn || { value: "" }, ft: f.ft, ff: f.ff, sc: f.sc, sn: f.sn, sd: f.sd, se: f.se }; await act(a, "assign", fake); }
      } finally { btn.disabled = false; }
      if (S.sl) S.sl.sel.clear(); layer.innerHTML = ""; S.scans = list ? [] : S.scans; render(); scheduleAlertCheck(); toast(`Assigned ${targets.length} device(s) to ${f.fn && f.fn.value.trim() ? f.fn.value.trim() : f.fp.value.trim()}. ${targets.length === 1 ? "It's" : "They're"} out of stock now.`);
    });
  }
  function addAssetPanel(presetTag, presetType) {
    openId = null; const e0 = S.ent === "All" ? ENT[0] : S.ent;
    layer.innerHTML = `<div class="scrim" data-close></div><aside class="panel" role="dialog" aria-modal="true" aria-label="Add asset"><div class="ph"><div style="flex:1"><b style="font-size:16px">Add asset</b><div class="count">New devices start as In Stock unless you pick another status.</div></div><button class="btn" data-close>Close</button></div>
  <div class="pb"><form class="form" id="naf"><label for="na-type">Device type<select id="na-type">${TYPES_VIEW.map((t) => `<option ${t === presetType ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
  <label for="na-ent">Entity<select id="na-ent">${ENT_VIEW.map((e) => `<option ${e === e0 ? "selected" : ""}>${esc(e)}</option>`).join("")}</select></label>
  <label for="na-tag">Asset tag / hostname (leave blank to auto-number)<input id="na-tag" value="${esc(presetTag || "")}" placeholder="e.g. INFXHOU-CAM-0001"></label>
  <label for="na-ser">Serial number (leave blank if the item has none)<input id="na-ser"></label>
  <label for="na-model">Make / model<input id="na-model" placeholder="e.g. Jabra Evolve2 40"></label>
  <label for="na-st">Status<select id="na-st"><option>In Stock</option><option>Under Repair</option><option>Disabled</option></select></label>
  <label for="na-qty">Quantity (for bulk items like headsets)<input id="na-qty" type="number" min="1" max="200" value="1"></label>
  <div class="acts"><button class="btn p" type="submit">Add to inventory</button><button class="btn" type="button" data-close>Cancel</button></div></form>
  <p class="count" style="margin:0">Need a type that's not listed, like Camera or Dock? Add it in Settings › Lists › Device types.</p></div></aside>`;
    layer.querySelector("#na-type").focus();
  }
  function prefixFor(ent) {
    const c = {}; assets.filter((a) => a.entity === ent && a.tag && /^[A-Z0-9]+-/.test(a.tag)).forEach((a) => { const p = a.tag.split("-")[0]; c[p] = (c[p] || 0) + 1; });
    const best = Object.entries(c).sort((x, y) => y[1] - x[1])[0]; return best ? best[0] : "INFX" + ent.replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase();
  }
  function nextTags(type, ent, n) {
    const pre = `${prefixFor(ent)}-${CODE[type] || type.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase()}-`;
    let max = 0; assets.forEach((a) => { if (a.tag && a.tag.startsWith(pre)) { const k = parseInt(a.tag.slice(pre.length), 10); if (k > max) max = k; } });
    return Array.from({ length: n }, (_, i) => pre + String(max + 1 + i).padStart(4, "0"));
  }
  async function submitAdd(f) {
    const t = f["na-type"].value, en = f["na-ent"].value, st = f["na-st"].value, q = Math.min(200, Math.max(1, parseInt(f["na-qty"].value, 10) || 1));
    const tag1 = f["na-tag"].value.trim().toUpperCase(); const auto = nextTags(t, en, q);
    const recs = Array.from({ length: q }, (_, i) => { const r = { type: t, entity: en, status: st, tag: i === 0 && tag1 ? tag1 : auto[i], condition: "New" }; if (i === 0 && f["na-ser"].value.trim()) r.serial = f["na-ser"].value.trim().toUpperCase(); if (f["na-model"].value.trim()) r.model = f["na-model"].value.trim(); return r; });
    const made = await safe(() => db.Asset.bulkCreate(recs), "Couldn't add the asset");
    if (Array.isArray(made)) made.forEach((a) => { assets.push(a); logEvent(a, st === "In Stock" ? "Added" : st, st === "In Stock" ? "received into stock" : "added"); });
    else await load();
    reindex(); layer.innerHTML = ""; render(); scheduleAlertCheck();
    toast(q > 1 ? `${q} × ${t} added to ${en} (${recs[0].tag} to ${recs[q - 1].tag})` : `${recs[0].tag} added to ${en}`);
  }
  async function addType() {
    const el = $("newType"); const n = (el && el.value || "").trim(); if (!n) { el && el.focus(); toast("Type the new device type first"); return; }
    if (TYPES.some((x) => x.toLowerCase() === n.toLowerCase())) { toast(`${n} already exists`); return; }
    TYPES.push(n); CODE[n] = n.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase(); ENT.forEach((e) => { MINS[e] = MINS[e] || {}; MINS[e][n] = 0; });
    if (await saveSettings({})) { reindex(); render(); toast(`${n} added. It now shows in Add asset, In stock, filters and stock targets.`); }
  }
  async function addEntity() {
    const el = $("newEnt"); const n = (el && el.value || "").trim(); if (!n) { el && el.focus(); toast("Type the new entity name first"); return; }
    if (ENT.some((e) => e.toLowerCase() === n.toLowerCase())) { toast(`${n} already exists`); return; }
    ENT.push(n); MINS[n] = {}; TYPES.forEach((t) => (MINS[n][t] = 0));
    if (await saveSettings({})) { reindex(); render(); toast(`${n} added. It now appears in filters, the Overview, Project totals and the In stock table.`); }
  }
  async function offboard(key) {
    const p = allPeople().find((x) => personKey(x) === key); if (!p) return; const k = assetsOfPerson(p).filter((a) => a.status === "Allocated");
    for (const a of k) { await saveAsset(a, { status: "Unreturned", recovery_requested: today(), recovery_due: plusDays(14), recovery_method: "Prepaid return label", recovery_carrier: "UPS", recovery_tracking: "" }); logEvent(a, "Unreturned", `${p.name} offboarded, recovery requested`); }
    synth = null; reindex(); render(); toast(`${k.length} device(s) set to Recovery pending for ${p.name}`);
  }
  let scanSeq = 0;
  async function unscan(id) {
    const i = S.scans.findIndex((s) => s.id === id); if (i < 0) return; const s = S.scans[i], tg = s.a.tag || s.a.serial; let msg = `Removed ${tg} from the scan list`;
    if (s.res === "ok" && s.before) {
      if (s.a.status === "In Stock") { await saveAsset(s.a, s.before); logEvent(s.a, "Scan undone", `${s.mode} scan removed, back to ${s.before.status}${s.before.person_name ? " with " + s.before.person_name : ""}`); synth = null; reindex(); scheduleAlertCheck(); msg += ` and put it back to ${s.before.status}`; }
      else msg += `. It was changed after the scan, so its status (${s.a.status}) was kept`;
    } else if (s.res === "ok" && s.mode === "Audit") logEvent(s.a, "Scan undone", "audit scan removed");
    S.scans.splice(i, 1); if (s.res === "ok") S.session = Math.max(0, S.session - 1);
    render(); toast(msg);
  }
  const findTag = (v) => { v = v.trim().toUpperCase(); return assets.find((x) => (x.tag || "").toUpperCase() === v) || assets.find((x) => (x.serial || "").toUpperCase() === v); };
  async function scan(v) {
    const a = findTag(v); const n = new Date(), time = `${n.getHours()}:${String(n.getMinutes()).padStart(2, "0")}:${String(n.getSeconds()).padStart(2, "0")}`;
    // Details: the scanned barcode opens the asset's core fields, or a new asset form when the tag is new
    if (S.mode === "Details") { if (a) scanDetailsPanel(a); else addAssetPanel(v.trim()); return; }
    if (!a) S.scans.unshift({ id: ++scanSeq, a: { tag: v }, res: "bad", time });
    else if (S.scans.some((s) => s.a === a && s.res === "ok")) S.scans.unshift({ id: ++scanSeq, a, res: "dup", time });
    else {
      let label = "In stock", msg = "marked In Stock", before = null;
      if (S.mode === "Receive" || S.mode === "Return") {
        const prev = a.p ? a.p.name : "";
        before = { status: a.status }; for (const k of Object.keys(CLEAR_ASSIGN)) before[k] = a[k] ?? "";
        await saveAsset(a, { status: "In Stock", ...CLEAR_ASSIGN });
        logEvent(a, prev ? "Returned" : "In Stock", `${prev ? "from " + prev + ", " : ""}back in stock (scanned)`); synth = null; reindex();
        if (prev) msg = `returned from ${prev} and marked In Stock`;
      } else if (S.mode === "Assign") { label = "Ready to assign"; msg = "added to the assignment list. Click 'Assign to a person' when done."; }
      else { label = "Verified"; msg = `verified on site · status ${a.status}`; logEvent(a, "Audited", `verified on site · ${a.status}`); }
      S.scans.unshift({ id: ++scanSeq, a, res: "ok", time, label, msg, mode: S.mode, before }); S.session++;
    }
    render(); root.querySelector("#scan")?.focus();
  }
  // ---------- scan details: the scanned barcode's core fields ----------
  function scanDetailsPanel(a) {
    layer.innerHTML = `<div class="scrim" data-close></div><aside class="panel" role="dialog" aria-modal="true" aria-label="Scanned asset details">
  <div class="ph"><div style="flex:1;display:grid;gap:6px"><span class="tag" style="justify-self:start;font-size:14px">${esc(a.tag || a.serial)}</span><div style="color:var(--mut);font-size:13px">Scanned · ${esc(a.type)} · ${esc(a.entity)}</div></div><button class="btn" data-close aria-label="Close">Close</button></div>
  <div class="pb"><form class="form" id="sdf" data-id="${a.id}">
   <label for="sd-tag">Asset tag / hostname<input id="sd-tag" value="${esc(a.tag)}" autocomplete="off"></label>
   <label for="sd-type">Device type<select id="sd-type">${TYPES_VIEW.map((t) => `<option ${t === a.type ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
   <label for="sd-ent">Entity<select id="sd-ent">${[...new Set([...ENT_VIEW, a.entity])].map((x) => `<option ${x === a.entity ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
   <label for="sd-ser">Serial number<input id="sd-ser" value="${esc(a.serial)}" autocomplete="off"></label>
   <label for="sd-model">Make / model<input id="sd-model" value="${esc(a.model)}"></label>
   <label for="sd-st">Status<select id="sd-st">${ST.map((s) => `<option ${s === a.status ? "selected" : ""}>${s}</option>`).join("")}</select></label>
   <div class="acts"><button class="btn p" type="submit">Save to asset</button><button class="btn" type="button" data-close>Cancel</button></div></form>
   <p class="count" style="margin:0">Saving writes the changes to ${esc(a.tag || a.serial)} and logs them in its history. Cancel leaves the asset unchanged and returns you to scanning.</p></div></aside>`;
    layer.querySelector("#sd-tag")?.focus();
  }
  async function saveScanDetails(a, f) {
    const before = a.status;
    const nv = { tag: f["sd-tag"].value.trim(), type: f["sd-type"].value, entity: f["sd-ent"].value, serial: f["sd-ser"].value.trim(), model: f["sd-model"].value.trim(), status: f["sd-st"].value };
    const ch = {}, desc = [];
    Object.entries(nv).forEach(([k, v]) => { if ((a[k] || "") !== v) { ch[k] = v; desc.push(`${k}: ${a[k] || "—"} → ${v || "—"}`); } });
    if (!desc.length) { toast("Nothing changed"); layer.innerHTML = ""; root.querySelector("#scan")?.focus(); return; }
    const oldTag = a.tag;
    await saveAsset(a, ch);
    logEvent(a, before !== a.status ? a.status : "Edited", `${desc.join("; ")} (scanned)`);
    if (ch.tag && oldTag) for (const k of kidsOf(a)) if (!k.parent_row && k.parent_tag === oldTag) await saveAsset(k, { parent_tag: ch.tag });
    synth = null; reindex(); layer.innerHTML = ""; render(); scheduleAlertCheck();
    toast(`${a.tag || a.serial} saved to the asset`);
    root.querySelector("#scan")?.focus();
  }

  // ---------- router + events ----------
  const V = { overview, projects: projectsView, instock: instockView, stock: stockListView, assets: assetsView, people: peopleView, scan: scanView, export: exportView, admin: adminView, help: helpView };
  const cur = () => { const h = location.hash.slice(1); return V[h] ? h : "overview"; };
  function render(keep) {
    document.documentElement.dataset.skin = S.skin; document.documentElement.dataset.view = cur();
    if (PREF.theme === "light" || PREF.theme === "dark") document.documentElement.dataset.theme = PREF.theme; else delete document.documentElement.dataset.theme;
    const ae = document.activeElement; const id = keep && ae && root.contains(ae) && ae.id, pos = id && ae.selectionStart; const ds = ae && root.contains(ae) && ae.dataset, cellKey = ds && ["cell", "tg", "al"].map((k) => (ds[k] ? `[data-${k}="${CSS.escape(ds[k])}"]` : "")).find(Boolean);
    root.querySelectorAll(".side a").forEach((a) => a.setAttribute("aria-current", a.getAttribute("href") === "#" + cur() ? "page" : "false"));
    $("seg").innerHTML = ["All", ...ENT_VIEW].map((e) => `<button data-ent="${esc(e)}" aria-pressed="${S.ent === e}">${e === "All" ? "All entities" : esc(e)}</button>`).join("");
    if (!S.loaded) return;
    view.innerHTML = (readOnly ? '<p class="count" role="status">Read-only access · You can browse and export inventory.</p>' : "") + alertBanner() + V[cur()]();
    applyReadOnly();
    if (id) { const el = root.querySelector("#" + id); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (e) { /* not a text field */ } } }
    if (cellKey) { const el = root.querySelector(cellKey); if (el) { el.focus(); el.select(); } }
  }
  function cntChanged() {
    const i = $("cnt"), more = $("cntmore"), hint = $("cnthint"); if (!i || !S.stk) return;
    const cur = stockOf(S.stk.type), v = Math.max(0, parseInt(i.value, 10) || 0), d = v - cur, t = S.stk.type;
    more.style.display = d ? "flex" : "none";
    hint.textContent = !d ? "Type the new number or use − / +. Added units show as “No tag” in In stock assets until you tag them." : d > 0 ? `Adds ${d} untagged ${d === 1 ? t.toLowerCase() : plural(t).toLowerCase()} to stock (${cur} → ${v}). Tag them later in In stock assets.` : `Removes ${-d} untagged ${-d === 1 ? t.toLowerCase() : plural(t).toLowerCase()} (${cur} → ${v}). Tagged devices aren't removed by count; mark those Lost, Disabled or Decommissioned.`;
  }
  const onHash = () => { S.stk = null; if (cur() !== "help") S.lastPage = cur(); if (cur() !== "assets") { S.fType = ""; S.fStatus = ""; } S.q = ""; pageSize = 100; $("gq").value = ""; render(); window.scrollTo(0, 0); if (cur() === "scan") root.querySelector("#scan")?.focus(); if (cur() === "help") showHelp(); };
  window.addEventListener("hashchange", onHash);
  const goAssets = (q, en, ty, st) => { if (en) S.ent = en; S.fType = ty || ""; S.fStatus = st || ""; if (cur() !== "assets") { location.hash = "assets"; setTimeout(() => { S.q = q || ""; S.fType = ty || ""; S.fStatus = st || ""; render(); }, 0); } else { S.q = q || ""; render(); } };
  root.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-themepick],[data-teamskin],[data-pnodev],[data-unscan],[data-ent],[data-go],[data-asset],[data-person],[data-close],[data-do],[data-cancel],[data-mode],[data-offboard],[data-assignto],button[data-skin],[data-addasset],[data-goto],[data-stk],[data-delivered],[data-recovered],[data-stkback],[data-sltype],[data-golist],[data-step],[data-bulk],[data-addtype],[data-guide],[data-ask],#addEnt,#addType,#dl,#xlimport,#more,#assignScanned,[data-sd],[data-addtag]");
    if (!t) return;
    if (e.target.closest(".stkcb,#stkall")) return;
    if (t.dataset.pnodev) { S.pNoDev = t.dataset.pnodev === "1"; S.person = null; render(); return; }
    if (t.dataset.unscan) { t.disabled = true; try { await unscan(Number(t.dataset.unscan)); } finally { t.disabled = false; } return; }
    if (t.dataset.recovered) { t.disabled = true; try { await markRecovered(t.dataset.recovered); } finally { t.disabled = false; } return; }
    if (t.dataset.delivered) { t.disabled = true; try { await markDelivered(t.dataset.delivered); } finally { t.disabled = false; } return; }
    if (t.dataset.stk) { e.preventDefault(); S.stk = { type: t.dataset.stk }; render(); window.scrollTo(0, 0); return; }
    if (t.dataset.stkback !== undefined) { S.stk = null; render(); window.scrollTo(0, 0); return; }
    if (t.dataset.sltype !== undefined) { S.sl.type = t.dataset.sltype; render(); return; }
    if (t.dataset.golist !== undefined) { e.preventDefault(); S.sl = { type: t.dataset.golist, ent: "", q: "", sel: new Set() }; location.hash = "stock"; return; }
    if (t.dataset.step) { const i = $("cnt"); if (i) { i.value = Math.max(0, (parseInt(i.value, 10) || 0) + parseInt(t.dataset.step, 10)); cntChanged(); } return; }
    if (t.dataset.bulk) { if (t.dataset.bulk === "clear") { S.sl.sel.clear(); render(); } else bulkPanel(t.dataset.bulk); return; }
    if (t.dataset.addtype) { addAssetPanel("", t.dataset.addtype); return; }
    if (t.dataset.sd) { const a = byId.get(t.dataset.sd); if (a) scanDetailsPanel(a); return; }
    if (t.dataset.addtag) { addAssetPanel(t.dataset.addtag); return; }
    if (t.matches("button[data-skin]")) { S.skin = t.dataset.skin; setPref({ skin: S.skin }); render(); toast(`Design ${S.skin} · ${SKINS[S.skin][0]} is now your design. Everyone else keeps their own.`); return; }
    if (t.dataset.themepick) { setPref({ theme: t.dataset.themepick }); render(); toast(PREF.theme === "auto" ? "Light or dark now follows your computer" : `${PREF.theme === "dark" ? "Dark" : "Light"} theme on, just for you`); return; }
    if (t.dataset.teamskin) { if (!isAdmin) return; S.teamSkin = t.dataset.teamskin; render(); if (await saveSettings({ skin: S.teamSkin })) toast(`Design ${S.teamSkin} is now the team default for people who haven't picked one`); return; }
    else if (t.dataset.ent) { S.ent = t.dataset.ent; render(); }
    else if (t.dataset.go !== undefined) { const [en, ty, st] = t.dataset.go.split("|"); goAssets("", en, ty, st); }
    else if (t.dataset.asset) panel(t.dataset.asset);
    else if (t.dataset.person) { S.person = t.dataset.person; render(); }
    else if (t.dataset.close !== undefined) { layer.innerHTML = ""; openId = null; if (cur() === "scan") root.querySelector("#scan")?.focus(); }
    else if (t.dataset.do) panel(openId, t.dataset.do);
    else if (t.dataset.cancel !== undefined) panel(openId);
    else if (t.dataset.mode) { S.mode = t.dataset.mode; render(); root.querySelector("#scan")?.focus(); }
    else if (t.dataset.offboard) offboard(t.dataset.offboard);
    else if (t.dataset.assignto) { const p = allPeople().find((x) => personKey(x) === t.dataset.assignto); assignPanel(null, p && p.email); }
    else if (t.dataset.goto) { location.hash = t.dataset.goto; }
    else if (t.dataset.guide) showGuide(t.dataset.guide);
    else if (t.dataset.ask) askHelp(t.dataset.ask);
    else if (t.matches("[data-addasset]")) addAssetPanel();
    else if (t.id === "addEnt") addEntity();
    else if (t.id === "addType") addType();
    else if (t.id === "dl") download();
    else if (t.id === "xlimport") runImport();
    else if (t.id === "more") { pageSize += 100; render(); }
    else if (t.id === "assignScanned") assignPanel(S.scans.filter((s) => s.res === "ok").map((s) => s.a).filter((a, i, arr) => arr.indexOf(a) === i));
  });
  root.addEventListener("submit", async (e) => {
    if (readOnly && e.target.id !== "hf") { e.preventDefault(); toast("Your account has read-only access"); return; }
    if (e.target.id === "hf") { e.preventDefault(); askHelp(e.target.elements.hq.value); return; }
    if (e.target.id === "cntf") { e.preventDefault(); const f = e.target.elements; const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; try { await saveCount(S.stk.type, parseInt(f.cnt.value, 10) || 0, SHARED, f["cnt-note"].value.trim()); } finally { btn.disabled = false; } return; }
    if (e.target.id === "remf") {
      e.preventDefault(); const f = e.target.elements;
      POL.shipEmails = f.re.value.split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /.+@.+\..+/.test(x)); POL.shipAssigner = f.ra.checked;
      if (await saveSettings({})) { render(); toast("Reminder settings saved"); }
      return;
    }
    if (e.target.id === "polf") {
      e.preventDefault(); const f = e.target.elements; const per = {};
      root.querySelectorAll("[data-pu]").forEach((i) => { const v = Math.max(0, parseInt(i.value, 10) || 0); if (v) per[i.dataset.pu] = v; });
      const tgs = {}, num = (i) => (i && i.value.trim() !== "" ? Math.max(0, parseInt(i.value, 10) || 0) : null);
      root.querySelectorAll("[data-tg]").forEach((i) => { const t = i.dataset.tg, tg = num(i), al = num(root.querySelector(`[data-al="${CSS.escape(t)}"]`)); if (tg != null || al != null) tgs[t] = { target: tg, alert: al }; });
      POL = { ...POL, users: countUsers(), buffer: Math.max(0, Math.min(100, parseFloat(f.pb.value) || 0)), alertPct: Math.max(1, Math.min(100, parseFloat(f.pa.value) || 50)), perUser: per, emails: f.pe.value.split(/[,;\s]+/).map((x) => x.trim()).filter((x) => /.+@.+\..+/.test(x)), targets: tgs };
      const bad = Object.entries(tgs).find(([t, v]) => (v.alert != null ? v.alert : calcAlert(v.target != null ? v.target : calcTarget(t))) > (v.target != null ? v.target : calcTarget(t)) && (v.target != null ? v.target : calcTarget(t)) > 0);
      if (bad) { toast(`${bad[0]}: Alert at can't be higher than the target`); return; }
      if (await saveSettings({})) { render(); toast("Stock policy saved"); scheduleAlertCheck(); }
      return;
    }
    if (e.target.id === "sdf") { e.preventDefault(); const a = byId.get(e.target.dataset.id); if (!a) return; const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; try { await saveScanDetails(a, e.target.elements); } finally { btn.disabled = false; } return; }
    if (e.target.id === "af") { e.preventDefault(); const a = byId.get(openId); const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; try { if (await act(a, e.target.dataset.mode, e.target.elements)) { await panel(a.id); render(); toast(`${a.tag || a.serial} updated and logged in history`); } } finally { btn.disabled = false; } }
    else if (e.target.id === "naf") { e.preventDefault(); const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; try { await submitAdd(e.target.elements); } finally { btn.disabled = false; } }
  });
  root.addEventListener("input", (e) => { if (e.target.id === "q") { S.q = e.target.value; pageSize = 100; render(true); } if (e.target.id === "slq") { S.sl.q = e.target.value; render(true); } if (e.target.id === "cnt") cntChanged(); if (e.target.id === "fr" || e.target.id === "fp" || e.target.id === "mt" || e.target.id === "rt") e.target.setCustomValidity(""); });
  root.addEventListener("change", async (e) => {
    if (e.target.id === "fType") { S.fType = e.target.value; render(); }
    if (e.target.id === "fStatus") { S.fStatus = e.target.value; render(); }
    if (e.target.id === "slent") { S.sl.ent = e.target.value; render(); }
    if (e.target.dataset && (e.target.dataset.tg || e.target.dataset.al)) {
      // target / alert boxes save on their own as soon as you leave the box
      const t = e.target.dataset.tg || e.target.dataset.al, num = (x) => (x && x.value.trim() !== "" ? Math.max(0, parseInt(x.value, 10) || 0) : null);
      const tg = num(root.querySelector(`[data-tg="${CSS.escape(t)}"]`)), al = num(root.querySelector(`[data-al="${CSS.escape(t)}"]`));
      const effT = tg != null ? tg : calcTarget(t), effA = al != null ? al : calcAlert(effT);
      if (effT > 0 && effA > effT) { toast(`${t}: Alert at can't be higher than the target`); return; }
      const prev = POL.targets[t]; const nt = { ...POL.targets }; if (tg == null && al == null) delete nt[t]; else nt[t] = { target: tg, alert: al };
      POL.targets = nt;
      await new Promise((r) => setTimeout(r, 0));
      if (await saveSettings({})) { render(); scheduleAlertCheck(); toast(`${t}: target ${target(t) || "none"}, alert at ${target(t) ? alertAt(t) : "—"}`); }
      else { POL.targets = { ...POL.targets, [t]: prev }; if (!prev) delete POL.targets[t]; render(); }
      return;
    }
    if (e.target.dataset && e.target.dataset.cell) {
      const i = e.target, [t, en] = i.dataset.cell.split("|"), v = i.value.trim() === "" ? NaN : parseInt(i.value, 10);
      const cur = assets.filter((a) => a.type === t && a.status === "In Stock" && a.entity === en).length;
      if (!Number.isFinite(v) || v < 0) { i.value = cur; toast("Enter a whole number, 0 or more"); return; }
      if (v === cur) return;
      i.classList.add("busy"); await new Promise((r) => setTimeout(r, 0)); // let Tab move focus first
      let ok = false; try { ok = await saveCount(t, v, en, "", en); } catch (err) { ok = false; }
      if (!ok) render();
    }
    if (e.target.classList.contains("stkcb")) { if (e.target.checked) S.sl.sel.add(e.target.dataset.id); else S.sl.sel.delete(e.target.dataset.id); render(); }
    if (e.target.id === "stkall") { stkList().slice(0, 500).forEach((a) => (e.target.checked ? S.sl.sel.add(a.id) : S.sl.sel.delete(a.id))); render(); }
    if (e.target.dataset.min) { const [en, t] = e.target.dataset.min.split("|"); const v = Math.max(0, parseInt(e.target.value, 10) || 0); MINS[en] = MINS[en] || {}; MINS[en][t] = v; if (await saveSettings({})) toast(`${t} minimum for ${en} set to ${v}`); }
  });
  $("gq").addEventListener("keydown", (e) => { if (e.key === "Enter") goAssets(e.target.value); });
  $("bq").addEventListener("keydown", (e) => { if (e.key === "Enter") { $("gq").value = e.target.value; goAssets(e.target.value); } });
  const onKey = (e) => {
    if (e.key === "Escape" && layer.innerHTML) { layer.innerHTML = ""; openId = null; return; }
    if (e.key === "Enter" && e.target.matches && e.target.matches("tr[data-asset]")) { panel(e.target.dataset.asset); return; }
    if (e.key === "Enter" && e.target.dataset && (e.target.dataset.cell || e.target.dataset.tg || e.target.dataset.al)) { e.preventDefault(); e.target.blur(); return; }
    if (e.key === "Escape" && e.target.dataset && e.target.dataset.cell) { e.target.value = e.target.defaultValue; e.target.blur(); return; }
    if (e.key === "Enter" && e.target.matches && e.target.matches("tr[data-stk]")) { S.stk = { type: e.target.dataset.stk }; render(); return; }
    if (e.target.id === "scan" && e.key === "Enter") { const v = e.target.value.trim(); if (v) scan(v); return; }
    if (e.target.id === "newType" && e.key === "Enter") addType();
    if (e.target.id === "newEnt" && e.key === "Enter") addEntity();
    if (cur() === "scan" && (e.key === "n" || e.key === "N") && e.target.id !== "scan" && !layer.innerHTML && S.scans[0] && S.scans[0].res === "bad") addAssetPanel(S.scans[0].a.tag);
    if (e.target.id === "scan" && (e.key === "n" || e.key === "N") && !e.target.value && S.scans[0] && S.scans[0].res === "bad") { e.preventDefault(); addAssetPanel(S.scans[0].a.tag); }
  };
  document.addEventListener("keydown", onKey);

  render();
  load().catch((e) => { console.error(e); view.innerHTML = `<section class="card empty"><h2 style="margin:0">Couldn't load the inventory</h2><p class="count" style="margin:0">${esc(e.message || e)}</p><button class="btn p" onclick="location.reload()">Try again</button></section>`; });
  return () => { clearTimeout(alertTimer); cleanDialogs(); readOnlyObserver.disconnect(); window.removeEventListener("hashchange", onHash); document.removeEventListener("keydown", onKey); };
}
