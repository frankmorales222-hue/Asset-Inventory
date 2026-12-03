import { esc, fmt, ic } from "../shared.js";

// `app` gives access to the inventory state and actions owned by mount() in app.js.
export function makePeoplePage(app) {
  // ---------- People ----------
  function allPeople() {
    const map = new Map(app.people.map((p) => [app.personKey(p), p]));
    app.assets.forEach((a) => { if ((a.person_email || a.person_name) && a.status !== "Decommissioned") { const k = a.person_email ? a.person_email.toLowerCase() : "n:" + (a.person_name || "").toLowerCase(); if (!map.has(k)) map.set(k, { name: a.person_name || a.person_email, email: a.person_email || "", entity: a.entity, virtual: true }); } });
    return [...map.values()];
  }
  function peopleView() {
    const q = app.S.q.trim().toLowerCase(); const AP = allPeople(); const withDev = app.userKeys();
    const noDev = AP.filter((p) => !withDev.has(app.personKey(p)));
    const P = AP.filter((p) => (!app.S.pNoDev || !withDev.has(app.personKey(p))) && (app.S.ent === "All" || p.entity === app.S.ent) && (!q || [p.name, p.email, ...app.assetsOfPerson(p).map((a) => a.tag)].join(" ").toLowerCase().includes(q))).sort((x, y) => (x.name || "").localeCompare(y.name || ""));
    if (!app.S.person || !P.some((x) => app.personKey(x) === app.S.person)) app.S.person = P[0] ? app.personKey(P[0]) : null;
    const p = P.find((x) => app.personKey(x) === app.S.person); const kit = p ? app.assetsOfPerson(p) : [];
    return `<div><h1>People</h1><div class="sub">Search by email, name or hostname to see what someone has right now. <b>${app.POL.users.toLocaleString()}</b> people have a device assigned (this is the Company users number used for stock targets).</div></div>
  <div class="pgrid"><section class="card" style="display:grid;gap:10px"><input type="search" id="q" placeholder="Email, name or hostname…" value="${esc(app.S.q)}" aria-label="Search people" style="font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:var(--soft);color:var(--fg)"><div class="count">${app.S.pNoDev ? `Showing ${P.length} without a device · <button class="lnk" data-pnodev="0">show everyone</button>` : `${P.length} people${app.S.ent === "All" && !q ? ` · ${(AP.length - noDev.length).toLocaleString()} with a device · <button class="lnk" data-pnodev="1" title="People with nothing assigned right now: leavers, devices lost, disabled or in recovery, or duplicate records">${noDev.length} without</button>` : ""}`}</div>
   <div class="plist">${P.slice(0, 120).map((x) => `<button data-person="${esc(app.personKey(x))}" aria-current="${app.personKey(x) === app.S.person}"><span>${esc(x.name)}</span><small>${esc(x.email || "no email on file")}</small></button>`).join("")}</div></section>
   <section class="card personcard" style="display:grid;gap:16px;align-content:start">${p ? `<div class="who"><div class="av">${esc((p.name || "?").split(/\s+/).map((s) => s[0]).join("").slice(0, 2).toUpperCase())}</div><div style="flex:1;min-width:0"><div style="font-size:20px;font-weight:800">${esc(p.name)}</div><div class="mono mut" style="color:var(--mut)">${esc(p.email)}</div><div class="mut" style="font-size:13px;color:var(--mut)">${[p.entity, p.department, p.location, p.work_mode].filter(Boolean).map(esc).join(" · ")}</div></div>
     <div class="acts"><button class="btn p" data-assignto="${esc(app.personKey(p))}">Assign device</button><button class="btn d" data-offboard="${esc(app.personKey(p))}">Offboard</button></div></div>
    <div><p class="sect">Currently assigned · ${kit.length} devices</p><div class="kit">${kit.map((a) => `<button class="k" data-asset="${a.id}">${ic(a.type)}<b>${esc(a.type)}</b><span class="tag" style="justify-self:start">${esc(a.tag || "—")}</span><span class="mut" style="font-size:12px;color:var(--mut)">SN <span class="mono">${esc(a.serial)}</span>${a.since ? " · since " + fmt(a.since) : ""} · ${esc(a.status)}</span></button>`).join("") || '<p class="mut" style="color:var(--mut)">Nothing assigned.</p>'}</div></div>` : "<p>No match.</p>"}</section></div>`;
  }
  return { allPeople, peopleView };
}
