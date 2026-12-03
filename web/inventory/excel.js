// Excel import (All_Region_Asset_Report layout) and exact-layout export.
// ExcelJS is passed in so this file works in the browser and in tests.

export const MASTER_HEADERS = [
  "Asset Type", "Asset Type 1", "Asset Tag / Hostname", "Serial number", "Duplicate Sr No.", "MAC Address",
  "Asset Tag / Hostname For Monitor No. 1", "Monitor Serial Number - No. 1",
  "Asset Tag / Hostname For Monitor No. 2", "Monitor Serial Number - No. 2",
  "Asset Tag / Hostname For Monitor No. 3", "Monitor Serial Number - No. 3",
  "Asset Status", "In Office / WFH-OOO (Out Of Office)", "Workstation", "Location", "Current Location",
  "Employee ID", "User Name", "User Email ID", "Department", "Designation", "Date Of Allocation",
  "Service Request Ticket No", "Signed Allocation Form Status (Availabe / Not Available / Pending)",
  "Date Of Received", "Old User Employee ID", "Old User Name", "Company Name (For Laptop) ",
  "Owner Name (HOD Name)", "Owner Email ID", "Purpose", "Classifications", "Severity / Identification",
  "Projects", "Remarks", "Status NEW / Replacment",
  // added at the end of the export: the service desk ticket held on the asset
  "Service Desk Ticket",
];
// header fill per column (A..AK), as in the original workbook
const FILL = MASTER_HEADERS.map((_, i) => (i === 4 || i === 5 ? "FFFF0000" : i >= 28 && i <= 34 ? "FF92D050" : "FFFFFF00"));
const BAD = new Set(["", "N/A", "NA", "N?A", "TBD", "-"]);
const TYPEN = { laptop: "Laptop", desktop: "Desktop", macbook: "MacBook", monitor: "Monitor", cpu: "Desktop" };
const STN = { allocated: "Allocated", "in stock": "In Stock", "under repair": "Under Repair", lost: "Lost", unreturned: "Unreturned", disabled: "Disabled", decommissioned: "Decommissioned", retired: "Decommissioned" };

function pad(n) { return String(n).padStart(2, "0"); }
export function cellText(v) {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === "object") {
    if ("result" in v) return cellText(v.result);
    if (v.richText) return v.richText.map((t) => t.text).join("").trim();
    if ("text" in v) return cellText(v.text);
    if (v.error) return "";
    return "";
  }
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  return String(v).trim();
}
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Reads the workbook and returns { assets, people, stats } ready to save.
export async function parseWorkbook(ExcelJS, arrayBuffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(arrayBuffer);
  let ws = wb.getWorksheet("US Master Inventory");
  if (!ws) ws = wb.worksheets.find((w) => { const r = w.getRow(1).values || []; return r.some((x) => /asset tag/i.test(cellText(x))); });
  if (!ws) throw new Error("Couldn't find the master inventory tab. It needs a header row with 'Asset Tag / Hostname'.");
  // map headers by name so column order can change
  const hdr = {}; ws.getRow(1).eachCell({ includeEmpty: false }, (c, col) => { hdr[norm(cellText(c.value))] = col; });
  const colOf = MASTER_HEADERS.map((h) => hdr[norm(h)] || 0);
  if (!colOf[2] && !colOf[3]) throw new Error("The sheet needs 'Asset Tag / Hostname' or 'Serial number' columns.");
  const lastCol = Math.max(ws.columnCount, 38);
  const assets = []; const people = new Map(); let skipped = 0;
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const v = colOf.map((c) => (c ? cellText(row.getCell(c).value) : ""));
    const extra = []; // cells to the right of the 37 known columns (e.g. an unlabeled "Disabled" note)
    for (let c = 1; c <= lastCol; c++) if (!colOf.includes(c)) { const t = cellText(row.getCell(c).value); if (t) extra.push(t); }
    if (!v[0] && !v[2] && !v[3]) { if (v.some(Boolean)) skipped++; continue; }
    const typ = TYPEN[v[0].toLowerCase()] || (v[0] ? v[0][0].toUpperCase() + v[0].slice(1) : "Laptop");
    const st = STN[v[12].toLowerCase()] || "In Stock";
    const proj = v[34], comp = v[28];
    const ent = proj ? (proj.toUpperCase() === "NI2" ? "Ni2" : proj) : (comp || "Unassigned");
    const email = BAD.has(v[19].toUpperCase()) ? "" : v[19].toLowerCase();
    const name = BAD.has(v[18].toUpperCase()) ? "" : v[18];
    if (email || name) {
      const k = email || name.toLowerCase();
      if (!people.has(k)) people.set(k, clean({ name: name || email, email, employee_id: v[17], department: v[20], designation: v[21], entity: ent, location: v[15], current_location: v[16], work_mode: v[13], hod_name: v[29], hod_email: v[30] }));
    }
    const keep = (x) => (BAD.has(x.toUpperCase()) ? "" : x);
    const a = clean({ tag: v[2], serial: v[3], type: typ, entity: ent, status: st, person_email: email, person_name: name, since: keep(v[22]), ticket: keep(v[23]), form_status: v[24], mac: keep(v[5]), condition: v[36], row_no: r, xl: v });
    if (extra.length) a.notes = "Sheet note: " + extra.join(" · ");
    assets.push(a);
    [[6, 7], [8, 9], [10, 11]].forEach(([ti, si], i) => {
      const mt = keep(v[ti]), ms = keep(v[si]);
      if (mt || ms) assets.push(clean({ tag: mt, serial: ms, type: "Monitor", entity: ent, status: st, person_email: email, person_name: name, parent_tag: v[2] || v[3] || `row:${r}`, parent_row: r, monitor_slot: i + 1, since: a.since, row_no: r }));
    });
  }
  return { assets, people: [...people.values()], stats: { rows: assets.filter((a) => !a.monitor_slot).length, skipped, sheet: ws.name } };
}
function clean(o) { const r = {}; for (const [k, v] of Object.entries(o)) if (v !== "" && v !== null && v !== undefined) r[k] = v; return r; }

// monitors link to their computer by original sheet row (imported) or by tag (added in the app)
export const mainKey = (a) => (a.row_no ? "r" + a.row_no : "t" + (a.tag || a.serial || a.id));
export const kidKey = (k) => (k.parent_row ? "r" + k.parent_row : "t" + k.parent_tag);

// Builds All_Region_Asset_Report.xlsx: Summary For Management, Summary, US Master Inventory.
export async function buildWorkbook(ExcelJS, { assets, peopleByEmail }) {
  const wb = new ExcelJS.Workbook();
  const live = assets;
  const count = (t, s) => live.filter((a) => a.type === t && (!s || a.status === s)).length;
  const bold = { bold: true };
  const blueFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCE6F1" } };
  const thin = { style: "thin", color: { argb: "FF9AA3AD" } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };

  // 1) Summary For Management
  const s1 = wb.addWorksheet("Summary For Management");
  s1.getCell("A1").value = "US"; s1.getCell("A1").font = bold;
   const cols1 = ["Allocated", "In Stock", "Lost", "Under Repair", "Decommissioned", "Unreturned", "Disabled"];
   s1.addRow(["Asset Type", "Allocated", "In Stock", "Lost", "Under Repair", "Retired", "Unreturned / Recovery Pending", "Disabled", "Grand Total"]);
  const rowsT = [["CPU", "Desktop"], ["Monitor", "Monitor"], ["Laptop", "Laptop"], ["MacBook", "MacBook"], ["Printer", "Printer"], ["Headset", "Headset"]];
  const extraTypes = [...new Set(assets.map((a) => a.type))].filter((t) => !rowsT.some((x) => x[1] === t));
  extraTypes.forEach((t) => rowsT.push([t, t]));
   rowsT.forEach(([label, t], i) => { const r = 3 + i; s1.addRow([label, ...cols1.map((c) => count(t, c)), { formula: `SUM(B${r}:H${r})` }]); });
  const last1 = 2 + rowsT.length;
   s1.addRow(["Grand Total", ..."BCDEFGHI".split("").map((c) => ({ formula: `SUM(${c}3:${c}${last1})` }))]);
  [2, last1 + 1].forEach((r) => s1.getRow(r).eachCell((c) => { c.font = bold; c.fill = blueFill; }));
  for (let r = 2; r <= last1 + 1; r++) s1.getRow(r).eachCell({ includeEmpty: true }, (c) => { c.border = box; });
  s1.columns.forEach((c, i) => { c.width = i === 0 ? 16 : i === 6 ? 30 : 14; });

  // 2) Summary (in stock by condition)
  const s2 = wb.addWorksheet("Summary");
  s2.addRow(["Row Labels", "In Stock", "In Stock", null, null, "In Stock Total"]);
  s2.addRow([null, null, "New Rampup", "OLD", "NEW", "Total"]);
  const cond = (a) => { const c = (a.condition || "").toLowerCase(); return /ramp/.test(c) ? "R" : /used|old|fair|good/.test(c) ? "O" : "N"; };
  const rows2 = [["CPU", "Desktop"], ["Dell thin Pc", "__thin"], ["Laptop", "Laptop"], ["MacBook", "MacBook"], ["Monitor", "Monitor"], ["Headset", "Headset"], ["Printer", "Printer"], ...extraTypes.map((t) => [t, t])];
  rows2.forEach(([label, t], i) => {
    const r = 3 + i; const st = live.filter((a) => a.type === t && a.status === "In Stock");
    s2.addRow([label, st.length, st.filter((a) => cond(a) === "R").length, st.filter((a) => cond(a) === "O").length, st.filter((a) => cond(a) === "N").length, { formula: `E${r}+D${r}+C${r}` }]);
  });
  const last2 = 2 + rows2.length;
  s2.addRow(["Grand Total", ..."BCDEF".split("").map((c) => ({ formula: `SUM(${c}3:${c}${last2})` }))]);
  [1, 2, last2 + 1].forEach((r) => s2.getRow(r).eachCell({ includeEmpty: true }, (c, col) => { if (col <= 6) { c.fill = blueFill; c.font = bold; } }));
  s2.columns.forEach((c, i) => { c.width = i === 0 ? 16 : 14; });

  // 3) US Master Inventory
  const s3 = wb.addWorksheet("US Master Inventory", { views: [{ state: "frozen", ySplit: 1 }] });
  const hr = s3.addRow(MASTER_HEADERS);
  hr.eachCell((c, col) => { c.font = bold; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: FILL[col - 1] } }; c.border = box; c.alignment = { wrapText: true, vertical: "middle" }; });
  hr.height = 45;
  const kids = new Map(); assets.forEach((a) => { if (a.parent_tag) { const k = kidKey(a); if (!kids.has(k)) kids.set(k, []); kids.get(k).push(a); } });
  const mains = assets.filter((a) => !a.parent_tag).sort((x, y) => (x.row_no || 1e9) - (y.row_no || 1e9));
  const isBad = (s) => BAD.has(String(s || "").trim().toUpperCase());
  mains.forEach((a, i) => {
    const r = i + 2; const o = a.xl || null; const x = o ? o.slice() : new Array(37).fill("");
    const p = a.person_email ? peopleByEmail.get(a.person_email) : null;
    const m = (kids.get(mainKey(a)) || []).filter((k) => k.status !== "Decommissioned").sort((u, w) => (u.monitor_slot || 9) - (w.monitor_slot || 9));
    if (!o) {
      // device added in the app: build the row from its record
      x[0] = a.type; x[1] = a.type + (m.length ? ` + ${m.length} Monitor${m.length > 1 ? "s" : ""}` : "");
      x[2] = a.tag || ""; x[3] = a.serial || ""; x[5] = a.mac || "";
      for (let s = 0; s < 3; s++) { x[6 + s * 2] = m[s] ? m[s].tag || "" : "N/A"; x[7 + s * 2] = m[s] ? m[s].serial || "" : "N/A"; }
      x[12] = a.status; x[14] = a.type; x[28] = a.entity; x[34] = a.entity; x[36] = a.condition || "New";
    } else {
      // imported row: keep the original cells and only rewrite what changed in the app
      if ((a.tag || "") !== o[2]) x[2] = a.tag || "";
      if ((a.serial || "") !== o[3]) x[3] = a.serial || "";
      if ((a.mac || "") !== (isBad(o[5]) ? "" : o[5])) x[5] = a.mac || "";
       const same = [0, 1, 2].every((s) => { const had = !isBad(o[6 + s * 2]) || !isBad(o[7 + s * 2]); const k = m.find((q) => q.monitor_slot === s + 1); return had ? !!k && (k.tag || "") === (isBad(o[6 + s * 2]) ? "" : o[6 + s * 2]) && (k.serial || "") === (isBad(o[7 + s * 2]) ? "" : o[7 + s * 2]) : !k; }) && m.every((k) => k.monitor_slot >= 1 && k.monitor_slot <= 3);
      if (!same) for (let s = 0; s < 3; s++) { x[6 + s * 2] = m[s] ? m[s].tag || "" : "N/A"; x[7 + s * 2] = m[s] ? m[s].serial || "" : "N/A"; }
      const origStatus = STN[(o[12] || "").toLowerCase()] || "In Stock";
      if (a.status !== origStatus) x[12] = a.status;
    }
    const origEmail = o && !isBad(o[19]) ? o[19].toLowerCase() : "";
    const origName = o && !isBad(o[18]) ? o[18] : "";
    const personChanged = !o || (a.person_email || "") !== origEmail || (!a.person_email && (a.person_name || "") !== origName);
    if (personChanged) {
      if (a.person_email || a.person_name) {
        x[18] = (p && p.name) || a.person_name || ""; x[19] = a.person_email || "";
        x[13] = (p && p.work_mode) || ""; x[15] = (p && p.location) || ""; x[16] = (p && p.current_location) || ""; x[17] = (p && p.employee_id) || ""; x[20] = (p && p.department) || ""; x[21] = (p && p.designation) || ""; x[29] = (p && p.hod_name) || x[29]; x[30] = (p && p.hod_email) || x[30];
        x[22] = a.since || ""; x[23] = a.ticket || ""; x[24] = a.form_status || "";
      } else if (o) {
        if (origName || origEmail) { x[27] = origName || origEmail; x[26] = o[17] || x[26]; }
        [13, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24].forEach((j) => { x[j] = ""; });
      }
    } else if (o) {
      if ((a.since || "") !== (isBad(o[22]) ? "" : o[22])) x[22] = a.since || "";
      if ((a.ticket || "") !== (isBad(o[23]) ? "" : o[23])) x[23] = a.ticket || "";
      if ((a.form_status || "") !== (o[24] || "")) x[24] = a.form_status || "";
    }
    const vals = x.map((val, j) => {
      if (j === 4) return { formula: `COUNTIF(D:D,D${r})` };
      if ((j === 22 || j === 25) && /^\d{4}-\d{2}-\d{2}$/.test(val)) { const [y, mo, d] = val.split("-").map(Number); return new Date(Date.UTC(y, mo - 1, d)); }
      if (j === 23 && /^\d+$/.test(val)) return Number(val);
      return val;
    });
    vals[37] = a.ticket || "";
    if (a.notes && a.notes.startsWith("Sheet note: ")) vals.push(a.notes.slice(12));
    const row = s3.addRow(vals);
    [22, 25].forEach((j) => { const c = row.getCell(j + 1); if (c.value instanceof Date) c.numFmt = "m/d/yyyy"; });
  });
  s3.columns.forEach((c, i) => { c.width = [12, 22, 22, 16, 10, 20][i] || (i >= 6 && i <= 11 ? 22 : 18); });
  s3.autoFilter = { from: "A1", to: "AL1" };
  return wb;
}
