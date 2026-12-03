import { esc, pill } from "../shared.js";
import { DATE_FIELDS, normalizeDate } from "../../../server/validation.js";

// Data quality: values in the inventory that need a person's attention, usually left over
// from the spreadsheet or Base44 (dates like 8.17.26, emails with spaces, repeated tags).
// Readable dates can be fixed in one step; the rest open the device to correct by hand.
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const LABEL = { since: "Assigned date", ship_date: "Date shipped", expected_delivery: "Expected delivery", delivered_date: "Delivered on", recovery_requested: "Recovery requested", recovery_due: "Return due" };
// "N/A", "-", "none", "TBD" and the like are placeholders, not serial numbers
const PLACEHOLDER = /^(n\/?a|na|none|nil|null|tbd|unknown|-+|0+|\.+|\?+)$/i;

export function makeQualityPage(app) {
  function findIssues() {
    const live = app.assets.filter((a) => a.status !== "Decommissioned");
    const dates = [], emails = [], tags = new Map(), serials = new Map(), assigned = [];
    for (const a of app.assets) {
      for (const f of DATE_FIELDS) {
        const v = a[f];
        if (v === undefined || v === null || v === "" || (typeof v === "string" && ISO.test(v))) continue;
        dates.push({ a, f, v, fix: normalizeDate(v) });
      }
      if (a.person_email && !EMAIL.test(a.person_email)) emails.push({ a, v: a.person_email });
    }
    for (const a of live) {
      const t = (a.tag || "").trim().toUpperCase(), s = (a.serial || "").trim().toUpperCase();
      if (t) tags.set(t, [...(tags.get(t) || []), a]);
      if (s && !PLACEHOLDER.test(s)) serials.set(s, [...(serials.get(s) || []), a]);
      if (a.status === "Allocated" && !a.person_email && !a.person_name) assigned.push({ a, why: "Allocated, but nobody is recorded as having it" });
      if (a.status === "In Stock" && (a.person_email || a.person_name)) assigned.push({ a, why: `In stock, but still shows ${a.person_name || a.person_email}` });
    }
    const badPeople = app.people.filter((p) => p.email && !EMAIL.test(p.email));
    const dups = (m) => [...m].filter(([, l]) => l.length > 1).sort((x, y) => y[1].length - x[1].length);
    return { dates, emails, badPeople, tagDups: dups(tags), serialDups: dups(serials), assigned };
  }

  const devBtn = (a) => `<button class="lnk" data-asset="${a.id}">${esc(a.tag || a.serial || a.type + " (no tag)")}</button>`;
  const more = (n, shown) => (n > shown ? `<p class="count" style="margin:8px 0 0">Showing ${shown} of ${n.toLocaleString()}.</p>` : "");
  const card = (title, n, hint, body) => `<section class="card"><h2>${title} <span class="pill" style="color:var(${n ? "--warn" : "--ok"});background:var(${n ? "--warn-s" : "--ok-s"})">${n ? n.toLocaleString() : "None"}</span></h2><p class="count" style="margin:-6px 0 12px">${hint}</p>${n ? body : ""}</section>`;

  function qualityView() {
    const q = findIssues();
    const fixable = q.dates.filter((d) => d.fix), stuck = q.dates.filter((d) => !d.fix);
    const total = q.dates.length + q.emails.length + q.badPeople.length + q.tagDups.length + q.serialDups.length + q.assigned.length;
    const dateRows = q.dates.slice(0, 200).map((d) => `<tr><td>${devBtn(d.a)}</td><td>${LABEL[d.f] || d.f}</td><td class="mono">${esc(d.v)}</td><td>${d.fix ? `<span class="mono">${d.fix}</span>` : '<span style="color:var(--bad)">Can\'t tell. Open the device to enter it.</span>'}</td></tr>`).join("");
    const dupTable = (list, label) => `<div class="scroll"><table class="clist"><thead><tr><th>${label}</th><th>Devices</th></tr></thead><tbody>${list.slice(0, 100).map(([v, l]) => `<tr><td class="mono">${esc(v)}</td><td>${l.map((a) => `${devBtn(a)} ${pill(a.status)}`).join(" · ")}</td></tr>`).join("")}</tbody></table></div>${more(list.length, 100)}`;
    return `<div><h1>Data quality</h1><div class="sub">${total ? `${total.toLocaleString()} things to check. Most come from the spreadsheet or the copy from Base44. Click a device to open and correct it.` : "Everything checks out: dates, emails, tags, serials and assignments all look right."}</div></div>
  ${card("Dates not in a standard format", q.dates.length, `Dates should look like 2026-08-17. ${fixable.length ? `${fixable.length.toLocaleString()} can be read with confidence (8.17.26 is read month first, as in the US).` : ""}${stuck.length ? ` ${stuck.length.toLocaleString()} can't be read and need a person.` : ""}`,
      `${fixable.length && !app.readOnly ? `<div style="margin-bottom:12px"><button class="btn p" data-fixdates>Fix ${fixable.length.toLocaleString()} date${fixable.length === 1 ? "" : "s"}</button> <span class="count">Each device's history records the change.</span></div>` : ""}<div class="scroll"><table class="clist"><thead><tr><th>Device</th><th>Field</th><th>Now</th><th>Becomes</th></tr></thead><tbody>${dateRows}</tbody></table></div>${more(q.dates.length, 200)}`)}
  ${card("Emails that don't look right", q.emails.length + q.badPeople.length, "Spaces, a missing @ or a missing domain stop reminders and stock alerts from reaching people.",
      `<div class="scroll"><table class="clist"><thead><tr><th>Where</th><th>Email</th></tr></thead><tbody>${q.emails.slice(0, 100).map((e) => `<tr><td>${devBtn(e.a)}</td><td class="mono">${esc(e.v)}</td></tr>`).join("")}${q.badPeople.slice(0, 100).map((p) => `<tr><td>Person · ${esc(p.name || "")}</td><td class="mono">${esc(p.email)}</td></tr>`).join("")}</tbody></table></div>`)}
  ${card("Tags used by more than one device", q.tagDups.length, "Each asset tag / hostname should belong to one device. Decommissioned devices aren't counted.", dupTable(q.tagDups, "Tag"))}
  ${card("Serial numbers used by more than one device", q.serialDups.length, "Usually a typo or the same device entered twice. Placeholders like N/A are ignored.", dupTable(q.serialDups, "Serial"))}
  ${card("Assignments that don't match the status", q.assigned.length, "A device's status and the person holding it should agree.",
      `<div class="scroll"><table class="clist"><thead><tr><th>Device</th><th>Problem</th></tr></thead><tbody>${q.assigned.slice(0, 200).map((x) => `<tr><td>${devBtn(x.a)}</td><td>${esc(x.why)}</td></tr>`).join("")}</tbody></table></div>${more(q.assigned.length, 200)}`)}`;
  }

  // Converts every date that can be read with confidence, in one all-or-nothing save.
  async function fixDates() {
    const byAsset = new Map();
    for (const d of findIssues().dates) if (d.fix) {
      const x = byAsset.get(d.a) || { fields: {}, notes: [] };
      x.fields[d.f] = d.fix; x.notes.push(`${LABEL[d.f] || d.f}: ${d.v} → ${d.fix}`);
      byAsset.set(d.a, x);
    }
    if (!byAsset.size) return;
    const n = [...byAsset.values()].reduce((s, x) => s + x.notes.length, 0);
    if (!window.confirm(`Change ${n} date${n === 1 ? "" : "s"} on ${byAsset.size} device${byAsset.size === 1 ? "" : "s"} to the standard format?`)) return;
    await app.commit([...byAsset].map(([a, x]) => ({ a, fields: x.fields, action: "Edited", detail: `dates cleaned up: ${x.notes.join("; ")}` })), "Couldn't fix the dates. Nothing was changed");
    app.synth = null; app.reindex(); app.render();
    app.toast(`${n} date${n === 1 ? "" : "s"} fixed and logged in history`);
  }

  return { qualityView, fixDates, findIssues };
}
