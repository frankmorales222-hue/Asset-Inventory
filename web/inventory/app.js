// Asset Inventory: state, data loading, device actions and event wiring.
// mount(root, { db, user, loadExcel, ... }) renders the whole app into root.
// Each page's HTML lives in ./pages/*.js; constants and small helpers in ./shared.js.
import { AUDIT_ACTIONS, CLEAR_ASSIGN, CODE0, COL, DEFAULT_ENT, DEFAULT_MIN, DEFAULT_TYPES, SAVE_FIELDS, SHARED, SHELL, ST, esc, fmt, pill, plusDays, recFields, recLine, recVals, shipFields, shipLine, shipVals, tm, toDate, today } from "./shared.js";
import { manageDialogs } from "./dialogs.js";
import { kidKey, mainKey } from "./excel.js";
import { makeOverviewPage } from "./pages/overview.js";
import { makeStockPages } from "./pages/stock.js";
import { makeAssetsPage } from "./pages/assets.js";
import { makePeoplePage } from "./pages/people.js";
import { makeScanPage } from "./pages/scan.js";
import { makeExportPage } from "./pages/export.js";
import { makeSettingsPage } from "./pages/settings.js";
import { makeHelpPage } from "./pages/help.js";
import { makeQualityPage } from "./pages/quality.js";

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
  const writeControls = "[data-do],[data-offboard],[data-assignto],[data-addasset],[data-recovered],[data-delivered],[data-addtype],[data-addtag],[data-unscan],[data-step],[data-cell],[data-bulk]:not([data-bulk=clear]),#assignScanned,#cnt,#scan,[data-fixdates]";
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
  let pageSize = 100;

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
  // Saves device changes and their history entries in one server transaction: either every
  // device is updated and logged, or nothing changes (for example when someone else edited
  // one of them first). steps: [{ a, fields, action, detail }]; action is optional.
  async function commit(steps, errorMsg) {
    const fieldsOf = new Map();
    for (const s of steps) if (s.fields) fieldsOf.set(s.a, { ...fieldsOf.get(s.a), ...s.fields });
    const updates = [...fieldsOf].map(([a, fields]) => {
      const data = {}; Object.keys(fields).forEach((k) => { if (SAVE_FIELDS.includes(k)) data[k] = fields[k] ?? ""; });
      data._expected_version = a._version || 0;
      return { id: a.id, data };
    });
    const evs = steps.filter((s) => s.action).map((s) => {
      const tag = (fieldsOf.get(s.a) || {}).tag ?? s.a.tag;
      return { asset_id: s.a.id, tag: tag || s.a.serial || "", action: s.action, detail: s.detail || "" };
    });
    if (!updates.length && !evs.length) return;
    const first = steps[0].a;
    const out = await safe(() => db.batch({ updates, events: evs }), errorMsg || `Couldn't save ${first.tag || first.serial || "the change"}`);
    for (const a of fieldsOf.keys()) Object.assign(a, out.assets.find((x) => x.id === a.id));
    const assetOf = new Map(steps.map((s) => [s.a.id, s.a]));
    for (const ev of evs) noteEvent(assetOf.get(ev.asset_id), ev);
    scheduleAlertCheck();
  }
  // Shows a history entry right away, without waiting for a reload.
  function noteEvent(a, ev) {
    const shown = { ...ev, by: me, at: new Date().toISOString() };
    events.unshift(shown); if (a && a._hist) a._hist.push(shown);
  }
  // A history entry on its own (audits, counts): nothing else changes with it.
  function logEvent(a, action, detail) {
    const ev = { asset_id: a.id, tag: a.tag || a.serial || "", action, detail: detail || "" };
    noteEvent(a, ev);
    db.AssetEvent.create(ev).catch((e) => { console.error(e); toast("Couldn't record that in the history: " + (e.message || e)); });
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
  // Plans the change for one device (and the monitors that go with it) and saves it all at
  // once. With `plan`, the steps are added to it instead, for the caller to save together.
  async function act(a, mode, f, plan) {
    const note = f.fr.value.trim();
    if (["disable", "decom", "lost", "repair", "unret"].includes(mode) && !note) { f.fr.setCustomValidity("Add a reason so the history explains this change."); f.fr.reportValidity(); return false; }
    const steps = plan || [];
    const move = (x, fields, action, detail) => steps.push({ a: x, fields, action, detail });
    const done = async () => { if (plan) return true; await commit(steps); synth = null; reindex(); return true; };
    if (mode === "edit") {
      const nv = { tag: f["e-tag"].value.trim(), serial: f["e-ser"].value.trim(), type: f["e-type"].value, entity: f["e-ent"].value, model: f["e-model"].value.trim(), mac: f["e-mac"].value.trim(), condition: f["e-cond"].value.trim(), ticket: f["e-ticket"].value.trim(), notes: f["e-notes"].value.trim() };
      const ch = {}; const desc = [];
      Object.entries(nv).forEach(([k, v]) => { if ((a[k] || "") !== v) { ch[k] = v; desc.push(`${k}: ${a[k] || "—"} → ${v || "—"}`); } });
      if (!desc.length) { toast("Nothing changed"); return false; }
      const oldTag = a.tag; const kids = kidsOf(a);
      move(a, ch, "Edited", desc.join("; ") + (note ? " — " + note : ""));
      if (ch.tag && oldTag) for (const k of kids) if (!k.parent_row && k.parent_tag === oldTag) move(k, { parent_tag: ch.tag });
      return done();
    }
    if (mode === "ship") {
      const v = shipVals(f); const d = Object.entries(v).filter(([k, x]) => (a[k] || "") !== x).map(([k, x]) => `${k.replace("_", " ")}: ${x || "—"}`);
      if (!d.length) { toast("Nothing changed"); return false; }
      move(a, v, "Shipping", d.join("; ") + (note ? " — " + note : ""));
      const same = (x) => x !== a && x.status === a.status && (x.person_email || "") === (a.person_email || "");
      const group = new Set([...kidsOf(a).filter(same), ...(a.tracking_number ? assets.filter((x) => same(x) && x.tracking_number === a.tracking_number) : [])]);
      for (const k of group) move(k, v);
      return done();
    }
    if (mode === "rec") {
      const v = recVals(f); const d = Object.entries(v).filter(([k, x]) => (a[k] || "") !== x).map(([k, x]) => `${k.replace("recovery_", "return ")}: ${x || "—"}`);
      if (!d.length) { toast("Nothing changed"); return false; }
      move(a, v, "Recovery", d.join("; ") + (note ? " — " + note : ""));
      for (const k of kidsOf(a).filter((k) => k.status === "Unreturned" && (k.person_email || "") === (a.person_email || ""))) move(k, v);
      return done();
    }
    if (mode === "unret") {
      if (f.rm && f.rm.value !== "Drop-off at office" && !f.rt.value.trim()) { f.rt.setCustomValidity("Add the return tracking number so the return can be monitored."); f.rt.reportValidity(); return false; }
      const fields = { status: "Unreturned", recovery_requested: today(), ...recVals(f) };
      move(a, fields, "Unreturned", note);
      for (const k of kidsOf(a).filter((k) => k.status === "Allocated" && (k.person_email || "") === (a.person_email || ""))) move(k, fields, "Unreturned", `with ${a.tag || a.serial}${note ? " — " + note : ""}`);
      return done();
    }
    if (mode === "assign") {
      const email = f.fp.value.trim(); if (!/.+@.+\..+/.test(email)) { f.fp.setCustomValidity("Enter the person's email"); f.fp.reportValidity(); return false; }
      const p = await ensurePerson(email, f.fn.value.trim(), a.entity === SHARED ? ENT[0] : a.entity);
      const prev = a.p ? a.p.name : ""; const fields = { status: "Allocated", person_email: p.email, person_name: p.name, since: today(), ticket: f.ft.value.trim(), form_status: f.ff.value, assigned_by: me, carrier: "", tracking_number: "", ship_date: "", expected_delivery: "", delivered_date: "", ...shipVals(f) };
      if (a.entity === SHARED) fields.entity = p.entity && p.entity !== SHARED ? p.entity : (f["nh-ent"] && f["nh-ent"].value) || ENT[0];
      move(a, fields, "Assigned", `to ${p.name}${prev ? ` (was ${prev})` : ""}${note ? " — " + note : ""}`);
      for (const k of kidsOf(a).filter((k) => k.status !== "Decommissioned")) move(k, fields, "Assigned", `to ${p.name} with ${a.tag || a.serial}`);
    } else if (mode === "return") {
      const prev = a.p ? a.p.name : ""; const fields = { status: "In Stock", ...CLEAR_ASSIGN };
      move(a, fields, prev ? "Returned" : "In Stock", `${prev ? "from " + prev + ", " : ""}back in stock${note ? " — " + note : ""}`);
    } else {
      const s = { repair: "Under Repair", lost: "Lost", unret: "Unreturned", disable: "Disabled", decom: "Decommissioned" }[mode];
      const fields = { status: s }; if (s === "Decommissioned") Object.assign(fields, { person_email: "", person_name: "" });
      move(a, fields, s, s === "Decommissioned" ? `${note} · ${f.fw.value}` : note);
    }
    return done();
  }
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
        // every device is assigned, or none is
        const plan = [];
        if (f.ftag && f.ftag.value.trim()) { const a0 = targets.find((a) => !a.tag); const tg = f.ftag.value.trim().toUpperCase(); plan.push({ a: a0, fields: { tag: tg }, action: "Edited", detail: `tag: — → ${tg}` }); }
        for (const a of targets) { const fake = { fr: f.fr, fp: f.fp, fn: f.fn || { value: "" }, ft: f.ft, ff: f.ff, sc: f.sc, sn: f.sn, sd: f.sd, se: f.se }; await act(a, "assign", fake, plan); }
        await commit(plan, `Couldn't assign the device${targets.length === 1 ? "" : "s"}. Nothing was changed`);
        synth = null; reindex();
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
    const fields = { status: "Unreturned", recovery_requested: today(), recovery_due: plusDays(14), recovery_method: "Prepaid return label", recovery_carrier: "UPS", recovery_tracking: "" };
    await commit(k.map((a) => ({ a, fields, action: "Unreturned", detail: `${p.name} offboarded, recovery requested` })), `Couldn't offboard ${p.name}. Nothing was changed`);
    synth = null; reindex(); render(); toast(`${k.length} device(s) set to Recovery pending for ${p.name}`);
  }
  let scanSeq = 0;
  async function unscan(id) {
    const i = S.scans.findIndex((s) => s.id === id); if (i < 0) return; const s = S.scans[i], tg = s.a.tag || s.a.serial; let msg = `Removed ${tg} from the scan list`;
    if (s.res === "ok" && s.before) {
      if (s.a.status === "In Stock") { await commit([{ a: s.a, fields: s.before, action: "Scan undone", detail: `${s.mode} scan removed, back to ${s.before.status}${s.before.person_name ? " with " + s.before.person_name : ""}` }]); synth = null; reindex(); scheduleAlertCheck(); msg += ` and put it back to ${s.before.status}`; }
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
        await commit([{ a, fields: { status: "In Stock", ...CLEAR_ASSIGN }, action: prev ? "Returned" : "In Stock", detail: `${prev ? "from " + prev + ", " : ""}back in stock (scanned)` }]); synth = null; reindex();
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
    const steps = [{ a, fields: ch, action: ch.status && ch.status !== before ? ch.status : "Edited", detail: `${desc.join("; ")} (scanned)` }];
    if (ch.tag && oldTag) for (const k of kidsOf(a)) if (!k.parent_row && k.parent_tag === oldTag) steps.push({ a: k, fields: { parent_tag: ch.tag } });
    await commit(steps);
    synth = null; reindex(); layer.innerHTML = ""; render(); scheduleAlertCheck();
    toast(`${a.tag || a.serial} saved to the asset`);
    root.querySelector("#scan")?.focus();
  }

  // ---------- pages ----------
  // Page modules read and change the state above through `app`. Getters keep them in step with reassigned values.
  const app = {
    get $() { return $; },
    get ENT() { return ENT; }, set ENT(v) { ENT = v; },
    get ENT_VIEW() { return ENT_VIEW; }, set ENT_VIEW(v) { ENT_VIEW = v; },
    get MINS() { return MINS; }, set MINS(v) { MINS = v; },
    get POL() { return POL; }, set POL(v) { POL = v; },
    get PREF() { return PREF; },
    get S() { return S; },
    get TYPES() { return TYPES; }, set TYPES(v) { TYPES = v; },
    get TYPES_VIEW() { return TYPES_VIEW; }, set TYPES_VIEW(v) { TYPES_VIEW = v; },
    get activity() { return activity; },
    get alertAt() { return alertAt; },
    get askAI() { return askAI; },
    get assets() { return assets; }, set assets(v) { assets = v; },
    get assetsOfPerson() { return assetsOfPerson; },
    get assignPanel() { return assignPanel; },
    get calcAlert() { return calcAlert; },
    get calcTarget() { return calcTarget; },
    get countUsers() { return countUsers; },
    get cur() { return cur; },
    get db() { return db; },
    get emptyState() { return emptyState; },
    get inE() { return inE; },
    get isAdmin() { return isAdmin; },
    get isLow() { return isLow; },
    get kidsOf() { return kidsOf; },
    get layer() { return layer; },
    get load() { return load; },
    get loadExcel() { return loadExcel; },
    get commit() { return commit; },
    get logEvent() { return logEvent; },
    get me() { return me; },
    get ovr() { return ovr; },
    get readOnly() { return readOnly; },
    get pageSize() { return pageSize; }, set pageSize(v) { pageSize = v; },
    get people() { return people; }, set people(v) { people = v; },
    get peopleCount() { return peopleCount; },
    get personByEmail() { return personByEmail; }, set personByEmail(v) { personByEmail = v; },
    get personKey() { return personKey; },
    get plural() { return plural; },
    get reindex() { return reindex; },
    get render() { return render; },
    get root() { return root; },
    get safe() { return safe; },
    get saveSettings() { return saveSettings; },
    get scheduleAlertCheck() { return scheduleAlertCheck; },
    get stockOf() { return stockOf; },
    get synth() { return synth; }, set synth(v) { synth = v; },
    get target() { return target; },
    get toast() { return toast; },
    get user() { return user; },
    get userKeys() { return userKeys; },
    get workList() { return workList; },
  };
  const { overviewA, overviewB, overviewC, shipments, shipmentsCard, markDelivered, recoveries, recoveriesCard, markRecovered, trackingCard, overviewSkin, overview } = makeOverviewPage(app);
  const { projectsView, instockView, placeholders, typeStockView, saveCount, stkList, stockListView, bulkPanel } = makeStockPages(app);
  const { filtered, assetsView } = makeAssetsPage(app);
  const { allPeople, peopleView } = makePeoplePage(app);
  const { scanView } = makeScanPage(app);
  const { exportView, download } = makeExportPage(app);
  const { SKINS, adminView, runImport } = makeSettingsPage(app);
  const { H, countsText, pageName, botHtml, helpView, scrollChat, showHelp, askHelp, showGuide } = makeHelpPage(app);
  const { qualityView, fixDates } = makeQualityPage(app);

  // ---------- router + events ----------
  const V = { overview, projects: projectsView, instock: instockView, stock: stockListView, assets: assetsView, people: peopleView, scan: scanView, export: exportView, quality: qualityView, admin: adminView, help: helpView };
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
    const t = e.target.closest("[data-themepick],[data-teamskin],[data-pnodev],[data-unscan],[data-ent],[data-go],[data-asset],[data-person],[data-close],[data-do],[data-cancel],[data-mode],[data-offboard],[data-assignto],button[data-skin],[data-addasset],[data-goto],[data-stk],[data-delivered],[data-recovered],[data-stkback],[data-sltype],[data-golist],[data-step],[data-bulk],[data-addtype],[data-guide],[data-ask],#addEnt,#addType,#dl,#xlimport,#more,#assignScanned,[data-sd],[data-addtag],[data-fixdates]");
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
    if (t.dataset.fixdates !== undefined) { t.disabled = true; try { await fixDates(); } catch { /* already shown */ } finally { t.disabled = false; } return; }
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
