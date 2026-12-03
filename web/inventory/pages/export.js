import { esc } from "../shared.js";
import { buildWorkbook } from "../excel.js";

// `app` gives access to the inventory state and actions owned by mount() in app.js.
export function makeExportPage(app) {
  // ---------- Export ----------
  function exportView() {
    const hdr = [["Asset Type", "y"], ["Asset Type 1", "y"], ["Asset Tag / Hostname", "y"], ["Serial number", "y"], ["Duplicate Sr No.", "r"], ["MAC Address", "r"], ["Asset Tag / Hostname For Monitor No. 1", "y"], ["Monitor Serial Number - No. 1", "y"], ["Asset Tag / Hostname For Monitor No. 2", "y"], ["Monitor Serial Number - No. 2", "y"], ["Asset Tag / Hostname For Monitor No. 3", "y"], ["Monitor Serial Number - No. 3", "y"], ["Asset Status", "y"], ["In Office / WFH-OOO (Out Of Office)", "y"], ["Workstation", "y"], ["Location", "y"], ["…22 more columns", "y"], ["Company Name (For Laptop) ", "g"], ["Projects", "g"], ["Service Desk Ticket", "y"]];
    const rows = app.assets.filter((a) => app.inE(a) && !a.parent_tag).sort((x, y) => (x.row_no || 1e9) - (y.row_no || 1e9)).slice(0, 10).map((a) => { const m = app.kidsOf(a).filter((k) => k.status !== "Decommissioned").sort((u, w) => (u.monitor_slot || 9) - (w.monitor_slot || 9)); const mm = (i) => (m[i] ? [m[i].tag, m[i].serial] : ["N/A", "N/A"]); const x = a.xl || []; return [a.type, x[1] || a.type, a.tag, a.serial, 1, a.mac || "", ...mm(0), ...mm(1), ...mm(2), a.status, (a.p && a.p.work_mode) || x[13] || "", a.type, (a.p && a.p.location) || x[15] || "", "…", x[28] || a.entity, x[34] || a.entity, a.ticket || ""]; });
    return `<div style="display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;align-items:end"><div><h1>Export to Excel</h1><div class="sub">Builds All_Region_Asset_Report.xlsx in your exact layout: 3 tabs, 38 columns (the last one is the service desk ticket), same header colors. Includes every entity.</div></div><button class="btn p" id="dl">Download .xlsx</button></div>
  <section class="card"><div class="scroll"><table class="xl"><thead><tr>${hdr.map(([h, c]) => `<th class="${c}">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
  <p class="count" style="margin:12px 0 0">Preview of the first rows of the US Master Inventory tab. Linked monitors are placed back into the Monitor No. 1–3 columns. The two summary tabs are written with live counts. Rows you haven't changed in the app come out exactly as they were in your sheet.</p></section>`;
  }
  async function download() {
    const btn = app.$("dl"); if (btn) { btn.disabled = true; btn.textContent = "Building…"; }
    try {
      const ExcelJS = await app.loadExcel();
      const wb = await buildWorkbook(ExcelJS, { assets: app.assets, peopleByEmail: app.personByEmail });
      const buf = await wb.xlsx.writeBuffer();
      const d = new Date(); const name = `All_Region_Asset_Report - ${d.getDate()}-${d.toLocaleString("en-US", { month: "short" })}-${String(d.getFullYear()).slice(2)}.xlsx`;
      const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      app.toast(`Downloaded ${name}`);
    } catch (e) { console.error(e); app.toast("Export failed: " + (e.message || e)); }
    finally { if (btn) { btn.disabled = false; btn.textContent = "Download .xlsx"; } }
  }
  return { exportView, download };
}
