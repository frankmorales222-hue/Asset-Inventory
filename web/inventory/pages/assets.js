import { ST, esc, fmt, pill } from "../shared.js";

// `app` gives access to the inventory state and actions owned by mount() in app.js.
export function makeAssetsPage(app) {
  // ---------- Assets ----------
  function filtered() { const q = app.S.q.trim().toLowerCase(); return app.assets.filter((a) => app.inE(a) && (!app.S.fType || a.type === app.S.fType) && (!app.S.fStatus || a.status === app.S.fStatus) && (!q || [a.tag, a.serial, a.mac, a.model, a.ticket, a.person_name, a.person_email].join(" ").toLowerCase().includes(q))); }
  function assetsView() {
    const Fd = filtered(), sh = Fd.slice(0, app.pageSize);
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
   <div class="filters"><input type="search" id="q" placeholder="Filter by tag, serial, user, email or ticket…" value="${esc(app.S.q)}" aria-label="Filter assets">
    <select id="fType" aria-label="Type"><option value="">All types</option>${app.TYPES_VIEW.map((t) => `<option ${app.S.fType === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
    <select id="fStatus" aria-label="Status"><option value="">All statuses</option>${ST.map((s) => `<option ${app.S.fStatus === s ? "selected" : ""}>${s}</option>`).join("")}</select>
    <button class="btn p" data-addasset>Add asset</button></div>
   <div class="count">${Fd.length.toLocaleString()} devices${Fd.length > sh.length ? ` · showing first ${sh.length}` : ""}</div>
   <div class="scroll"><table class="dgrid"><thead><tr>${cols.map((c) => c.head).join("")}</tr></thead><tbody>
    ${sh.map((a) => `<tr tabindex="0" data-asset="${a.id}">${cols.map((c) => c.cell(a)).join("")}</tr>`).join("")}</tbody></table></div>
   ${Fd.length > sh.length ? `<div><button class="btn" id="more">Show ${Math.min(100, Fd.length - sh.length)} more</button></div>` : ""}</section>`;
  }
  return { filtered, assetsView };
}
