import { esc } from "../shared.js";

// `app` gives access to the inventory state and actions owned by mount() in app.js.
export function makeScanPage(app) {
  // ---------- Scan ----------
  function scanView() {
    const last = app.S.scans[0];
    const box = !last ? "" : last.res === "ok" ? ["--ok", "--ok-s", "✓", `${last.a.type} · ${last.a.entity} · ${last.msg}`] : last.res === "dup" ? ["--warn", "--warn-s", "!", "Already scanned in this session. No change made."] : ["--bad", "--bad-s", "?", "Unknown tag. Press N to add it as a new asset."];
    const A = app.assets.filter(app.inE);
    return `<div style="display:flex;gap:16px;align-items:end;justify-content:space-between;flex-wrap:wrap"><div><h1>Scan in / out</h1><div class="sub">Use a USB barcode scanner or type a tag and press Enter.</div></div>
   <div class="mode" role="group" aria-label="Scan mode">${["Receive", "Assign", "Return", "Audit", "Details"].map((m) => `<button data-mode="${m}" aria-pressed="${app.S.mode === m}">${m}</button>`).join("")}</div></div>
  <div class="ctx"><span>Entity <b>${app.S.ent === "All" ? "as recorded" : esc(app.S.ent)}</b></span><span>Signed in <b>${esc(app.me)}</b></span><span>This session <b>${app.S.session} scanned</b></span></div>
  <div class="scanwrap"><div style="display:grid;gap:14px;min-width:0">
   <div class="scanbox"><label for="scan">${app.S.mode} · scan a barcode or type a tag</label><input id="scan" placeholder="INFXHOU-LP-…" autocomplete="off"><div style="font-size:13px;color:var(--mut)">${{ Receive: "Marks each device In Stock.", Assign: "Collects devices, then pick the person to give them to.", Return: "Marks each device returned and In Stock.", Audit: "Confirms the device is on site. Nothing else changes.", Details: "Opens the scanned asset's fields so you can enter or correct them. A tag that isn't in the app yet opens a new asset form with the tag filled in." }[app.S.mode]} Green = done, amber = already scanned, red = unknown tag.</div></div>
   ${last ? `<div class="last" style="background:var(${box[1]});border-color:var(${box[0]})"><div class="ic" style="background:var(${box[0]})">${box[2]}</div><div style="min-width:0"><div class="tg">${esc(last.a.tag || last.a.serial)}</div><div>${esc(box[3])}</div></div><div style="display:flex;gap:12px;align-items:center">${last.res === "ok" ? `<button class="btn" data-sd="${last.a.id}">Enter details</button>` : last.res === "bad" ? `<button class="btn p" data-addtag="${esc(last.a.tag)}">Add new asset</button>` : ""}<div class="n">${app.S.session}</div></div></div>` : ""}
   ${app.S.mode === "Assign" && app.S.scans.some((s) => s.res === "ok") ? `<div class="card" style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><span>${app.S.scans.filter((s) => s.res === "ok").length} device(s) ready.</span><button class="btn p" id="assignScanned">Assign to a person</button></div>` : ""}
   <section class="card"><h2>Scan list</h2><div class="scroll"><table class="clist"><thead><tr><th>Time</th><th>Tag</th><th>Type</th><th>Entity</th><th>Result</th><th></th></tr></thead><tbody>
    ${app.S.scans.length ? app.S.scans.slice(0, 15).map((s) => { const c = s.res === "ok" ? "--ok" : s.res === "dup" ? "--warn" : "--bad"; return `<tr><td class="time">${s.time}</td><td><span class="tag">${esc(s.a.tag || s.a.serial)}</span></td><td>${esc(s.a.type || "—")}</td><td>${esc(s.a.entity || "—")}</td><td><span class="res" style="color:var(${c})">${s.res === "ok" ? s.label : s.res === "dup" ? "Duplicate scan" : "Unknown tag"}</span></td><td><button class="btn" data-unscan="${s.id}" title="${s.res === "ok" && s.before ? "Remove and undo this scan" : "Remove from the list"}" aria-label="Delete scan of ${esc(s.a.tag || s.a.serial)}">Delete</button></td></tr>`; }).join("") : '<tr><td colspan="6" style="color:var(--mut);padding:18px 10px">No scans yet in this session. Scanned devices will list here.</td></tr>'}</tbody></table></div></section>
  </div>
  <section class="card"><h2>Today's queue</h2>${app.workList(A)}</section></div>`;
  }
  return { scanView };
}
