import { CLEAR_ASSIGN, COL, esc, fmt, ic, plusDays, today, trackUrl } from "../shared.js";

// `app` gives access to the inventory state and actions owned by mount() in app.js.
export function makeOverviewPage(app) {
  // ---------- Overview A ----------
  function overviewA() {
    const A = app.assets.filter(app.inE); const cols = ["Allocated", "In Stock", "Under Repair", "Lost", "Unreturned", "Disabled", "Decommissioned"];
    const max = Math.max(1, ...app.TYPES_VIEW.flatMap((t) => cols.map((c) => A.filter((a) => a.type === t && a.status === c).length)));
    const stock = app.TYPES_VIEW.filter((t) => app.target(t) > 0).map((t) => ({ t, n: app.stockOf(t), m: app.alertAt(t), tg: app.target(t) }));
    return `<div><h1>Overview</h1><div class="sub">${A.filter((a) => a.status !== "Decommissioned").length.toLocaleString()} active devices · <span title="People with at least one device assigned. This is the Company users number used for stock targets.">${app.countUsers(A).toLocaleString()} users with devices</span> · ${app.S.ent === "All" ? "all entities" : esc(app.S.ent)}</div></div>
  <div class="esum">${app.ENT_VIEW.map((e) => { const E = app.assets.filter((a) => a.entity === e); const tot = E.filter((a) => a.status !== "Decommissioned").length || 1; return `<button class="es" data-ent="${esc(e)}" aria-pressed="${app.S.ent === e}"><span class="l">${esc(e)}</span><span class="n">${E.filter((a) => a.status !== "Decommissioned").length.toLocaleString()}</span><span class="l">${E.filter((a) => a.status === "In Stock").length} in stock · ${E.filter((a) => ["Under Repair", "Lost", "Unreturned", "Disabled"].includes(a.status)).length} need action</span><span class="stack">${cols.slice(0, 6).map((c) => `<i style="width:${(E.filter((a) => a.status === c).length / tot) * 100}%;background:var(${COL[c][0]})"></i>`).join("")}</span></button>`; }).join("")}</div>
  <div class="two"><section class="card"><h2>Management summary · type × status</h2><div class="scroll"><table class="heat"><thead><tr><th>Type</th>${cols.map((c) => `<th>${c === "Decommissioned" ? "Retired" : c === "Unreturned" ? "Unreturned / Recovery" : c}</th>`).join("")}<th>Total</th></tr></thead><tbody>
   ${app.TYPES_VIEW.map((t) => { const rw = cols.map((c) => A.filter((a) => a.type === t && a.status === c).length); return `<tr><td>${esc(t)}</td>${rw.map((n, i) => (n ? `<td class="c" style="background:color-mix(in srgb, var(${COL[cols[i]][0]}) ${Math.round(8 + (n / max) * 40)}%, transparent)" data-go="|${esc(t)}|${cols[i]}">${n}</td>` : `<td class="z">0</td>`)).join("")}<td><b>${rw.reduce((a, b) => a + b, 0)}</b></td></tr>`; }).join("")}
   <tr class="tot"><td>Total</td>${cols.map((c) => `<td>${A.filter((a) => a.status === c).length}</td>`).join("")}<td>${A.length}</td></tr></tbody></table></div>
   <div class="count" style="margin-top:8px">Cell shade = volume. Click a cell to open those devices.</div></section>
   <div style="display:grid;gap:16px"><section class="card"><h2>Needs action</h2>${app.workList(A)}</section>
   <section class="card"><h2>Stock vs target · company-wide</h2>${stock.map((s) => { const mx = Math.max(s.n, s.tg) * 1.1 || 1, low = s.n <= s.m; return `<div class="meter"><span>${esc(s.t)}</span><div class="tr"><i style="width:${(s.n / mx) * 100}%;background:var(${low ? "--bad" : "--ok"})"></i><s style="left:${(s.m / mx) * 100}%"></s></div><span style="text-align:right;${low ? "color:var(--bad);font-weight:900" : ""}">${s.n} / ${s.tg}</span></div>`; }).join("")}<div class="count">Bar = in stock · line = alert level (${app.POL.alertPct}% used) · numbers = in stock / target</div></section></div></div>`;
  }
  // ---------- Overview B ----------
  function overviewB() {
    const order = ["Allocated", "In Stock", "Under Repair", "Unreturned", "Lost", "Disabled"]; const A = app.assets.filter(app.inE);
    const ents = (app.S.ent === "All" ? app.ENT_VIEW : [app.S.ent]).map((e) => {
      const E = app.assets.filter((a) => a.entity === e && a.status !== "Decommissioned");
      const al = [["Unreturned", "recovery pending"], ["Under Repair", "in repair"], ["Lost", "lost"], ["Disabled", "disabled"]].map(([s, l]) => [s, l, E.filter((a) => a.status === s).length]).filter((x) => x[2]);
      return `<section class="ent"><header><b>${esc(e)}</b><small>${app.peopleCount(e)} people</small></header>
     <div class="big">${E.length.toLocaleString()}<small>active devices</small></div>
     <div class="sbar">${order.map((s) => `<i style="flex:${E.filter((a) => a.status === s).length};background:var(${COL[s][0]})"></i>`).join("")}</div>
     <div class="sleg">${order.slice(0, 3).map((s) => `<span><i style="background:var(${COL[s][0]})"></i>${E.filter((a) => a.status === s).length} ${s.toLowerCase()}</span>`).join("")}</div>
     <div class="devs">${app.TYPES_VIEW.map((t) => { const n = E.filter((a) => a.type === t && a.status === "In Stock").length, low = app.isLow(t); return `<button class="dv ${low ? "low" : ""}" data-go="${esc(e)}|${esc(t)}|In Stock" title="${esc(t)}: ${n} in stock here · company-wide ${app.stockOf(t)} of target ${app.target(t)}${low ? " · reorder" : ""}">${ic(t)}<b>${n}</b><span>${esc(t)} in stock</span></button>`; }).join("")}</div>
     <div class="alerts">${al.length ? al.map(([s, l, n]) => `<div><i style="background:var(${COL[s][0]})"></i>${n} ${l}</div>`).join("") : '<div style="color:var(--mut)">Nothing needs action</div>'}</div></section>`;
    }).join("");
    return `<div class="ents" ${app.S.ent !== "All" ? 'style="grid-template-columns:minmax(0,420px)"' : ""}>${ents}</div>
  <div class="two"><section class="card"><h2>Recent activity</h2>${app.activity(8)}</section><section class="card"><h2>Needs action</h2>${app.workList(A)}</section></div>`;
  }
  // ---------- Overview C ----------
  function overviewC() {
    const A = app.assets.filter(app.inE); const lane = ["In Stock", "Allocated", "Under Repair", "Unreturned", "Lost", "Disabled", "Decommissioned"];
    return `<div style="display:flex;justify-content:space-between;align-items:end;gap:16px;flex-wrap:wrap"><div><h1>Workbench</h1><div class="sub">${app.S.ent === "All" ? "All entities" : esc(app.S.ent)} · today</div></div><a class="btn p" href="#scan" style="text-decoration:none;font-size:16px;padding:12px 22px">Start scanning  ▸</a></div>
  <div class="lanes">${lane.map((s) => `<button class="ln" data-go="||${s}" style="border-top-color:var(${COL[s][0]})"><small>${s === "Decommissioned" ? "Retired" : s === "Unreturned" ? "Recovery" : s}</small><b>${A.filter((a) => a.status === s).length}</b></button>`).join("")}</div>
  <div class="two"><section class="card"><h2>Activity list</h2>${app.activity(12)}</section><section class="card" style="background:transparent;border:none;padding:0"><h2>Today's queue</h2>${app.workList(A)}<div style="display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--mut);margin-top:14px"><span><kbd>/</kbd> search</span><span><kbd>S</kbd> scan</span><span><kbd>Esc</kbd> close</span></div></section></div>`;
  }
  // ---------- shipments in transit (shown on the Overview until marked delivered) ----------
  function shipments() {
    const g = new Map();
    app.assets.filter((a) => app.inE(a) && a.status === "Allocated" && (a.tracking_number || a.ship_date) && !a.delivered_date).forEach((a) => {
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
    await app.commit(s.items.map((a) => ({ a, fields: { delivered_date: d }, action: "Delivered", detail: `${a.carrier || ""}${a.tracking_number ? " " + a.tracking_number : ""} delivered ${fmt(d)}`.trim() })));
    app.synth = null; app.reindex(); app.render(); app.toast(`Marked delivered: ${s.items.map((x) => x.tag || x.type).join(", ")}`);
  }
  // ---------- recoveries pending (leavers' devices), shown on the Overview until recovered ----------
  function recoveries() {
    const g = new Map();
    app.assets.filter((a) => app.inE(a) && a.status === "Unreturned").forEach((a) => {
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
    await app.commit(r.items.map((a) => ({ a, fields: { status: "In Stock", ...CLEAR_ASSIGN }, action: "Returned", detail: `recovered${who ? " from " + who : ""}, back in stock` })));
    app.synth = null; app.reindex(); app.render(); app.scheduleAlertCheck(); app.toast(`Recovered and back in stock: ${r.items.map((x) => x.tag || x.type).join(", ")}`);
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
  const overviewSkin = () => (app.S.skin === "B" ? overviewB() : app.S.skin === "C" ? overviewC() : overviewA());
  const overview = () => {
    if (!app.assets.length) return app.emptyState();
    const v = overviewSkin(), card = trackingCard();
    if (!card || (app.S.skin !== "A" && app.S.skin)) return card + v;
    const i = v.indexOf("</div>") + 6; return v.slice(0, i) + card + v.slice(i); // design A: below the Overview heading
  };

  return { overviewA, overviewB, overviewC, shipments, shipmentsCard, markDelivered, recoveries, recoveriesCard, markRecovered, trackingCard, overviewSkin, overview };
}
