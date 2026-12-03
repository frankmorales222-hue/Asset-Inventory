// Constants and small helpers used across the inventory pages. No app state lives here.

export const SHELL = `<div class="app">
  <nav class="side" aria-label="Main menu">
    <div class="logo"><span class="lg-img"><img src="/infinx-logo.png" alt="Infinx"></span><span class="lt-a">Asset Inventory</span><span class="lt-b">Inventory</span></div>
    <span class="navlinks"><a href="#overview" class="o1"><span class="la">Overview</span><span class="lb">Board</span></a><a href="#projects" class="o6">Project totals</a><a href="#instock" class="o6">In stock</a><a href="#stock" class="o6">In stock assets</a><a href="#assets" class="o2">Assets</a><a href="#people" class="o3">People</a><a href="#scan" class="o4"><span class="la">Scan in / out</span><span class="lb">Scan</span></a>
    <div class="grp">Records</div><a href="#export" class="o5"><span class="la">Export to Excel</span><span class="lb">Export</span></a><a href="#quality" class="o5">Data quality</a>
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

export const DEFAULT_ENT = ["Infinx Inc", "Infinx Solutions", "Ni2", "MRA", "Glidian"];
export const DEFAULT_TYPES = ["Laptop", "Desktop", "MacBook", "Monitor", "Docking Station", "Headset", "Printer"];
export const DEFAULT_MIN = {};
export const ST = ["In Stock", "Allocated", "Under Repair", "Lost", "Unreturned", "Disabled", "Decommissioned"];
export const CODE0 = { Laptop: "LP", Desktop: "DP", MacBook: "MAC", Monitor: "MO", Headset: "HS", Printer: "PR", Camera: "CAM", "Docking Station": "DS" };
export const COL = { "In Stock": ["--ok", "--ok-s"], "Allocated": ["--acc", "--acc-s"], "Under Repair": ["--warn", "--warn-s"], "Lost": ["--bad", "--bad-s"], "Unreturned": ["--orange", "--orange-s"], "Disabled": ["--vio", "--vio-s"], "Decommissioned": ["--gray", "--gray-s"] };
export const ICON = { "Docking Station": '<path d="M4 14h16v5H4z M7 14V9h10v5 M9.5 11.5h5 M7 17h2"/>', _: '<path d="M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 4 8-4 M12 11v10"/>', Camera: '<path d="M4 8h3l2-2h6l2 2h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>', Laptop: '<path d="M5 6h14v9H5z M3 17h18l-1.5 2h-15z"/>', Desktop: '<path d="M4 5h16v11H4z M9 20h6 M12 16v4"/>', MacBook: '<path d="M5 6h14v9H5z M2 17h20 M10 17v1h4v-1"/>', Monitor: '<path d="M3 4h18v12H3z M8 20h8 M12 16v4"/>', Headset: '<path d="M4 15v-3a8 8 0 0 1 16 0v3 M4 14h3v6H4z M17 14h3v6h-3z"/>', Printer: '<path d="M7 9V4h10v5 M5 9h14v7H5z M7 14h10v6H7z"/>' };
export const ic = (t) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICON[t] || ICON._}</svg>`;
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const pill = (s) => `<span class="pill" style="color:var(${(COL[s] || COL.Decommissioned)[0]});background:var(${(COL[s] || COL.Decommissioned)[1]})">${esc(s)}</span>`;
export const toDate = (s) => { if (!s) return null; if (s instanceof Date) return s; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return new Date(+m[1], +m[2] - 1, +m[3]); const d = new Date(s); return isNaN(d) ? null : d; };
export const fmt = (d) => { d = toDate(d); return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : ""; };
export const tm = (d) => { d = toDate(d); return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""; };
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const SHARED = "Company stock"; // new stock added by count; gets the person's entity when assigned
export const SAVE_FIELDS = ["tag", "serial", "type", "entity", "model", "status", "person_email", "person_name", "parent_tag", "parent_row", "monitor_slot", "since", "ticket", "form_status", "mac", "condition", "notes", "assigned_by", "carrier", "tracking_number", "ship_date", "expected_delivery", "delivered_date", "recovery_requested", "recovery_due", "recovery_method", "recovery_carrier", "recovery_tracking"];
// shipping: tracking links open the carrier's own tracking page
export const CARRIERS = ["UPS", "FedEx", "USPS", "Other", "Hand delivered / pickup"];
export const guessCarrier = (n) => (/^1Z/i.test(n) ? "UPS" : /^(94|93|92|95)\d{18,20}$/.test(n) ? "USPS" : /^\d{12}$|^\d{15}$/.test(n) ? "FedEx" : "");
export const trackUrl = (c, n) => { n = encodeURIComponent(n || ""); if (!n) return ""; if (c === "UPS") return `https://www.ups.com/track?tracknum=${n}`; if (c === "FedEx") return `https://www.fedex.com/fedextrack/?trknbr=${n}`; if (c === "USPS") return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`; return ""; };
export const CLEAR_REC = { recovery_requested: "", recovery_due: "", recovery_method: "", recovery_carrier: "", recovery_tracking: "" };
export const REC_METHODS = ["Prepaid return label", "Recovery box shipped", "Drop-off at office", "Courier pickup", "Other"];
export const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const CLEAR_ASSIGN = { person_email: "", person_name: "", since: "", ticket: "", form_status: "", assigned_by: "", carrier: "", tracking_number: "", ship_date: "", expected_delivery: "", delivered_date: "", ...CLEAR_REC };

// Database audit records (one per saved change) are kept for audits but not shown in the
// activity feed or device history, where the descriptive entries already cover each change.
export const AUDIT_ACTIONS = ["Asset create", "Asset update", "Asset delete", "Person create", "Person update", "Person delete"];

// Shipping and recovery form fields, shared by the device panel and the assign panel.
export const shipFields = (a) => `<fieldset class="ship"><legend>Shipping (optional)</legend><div class="ship2"><label for="sc">Carrier<select id="sc">${CARRIERS.map((c) => `<option ${(a && a.carrier ? a.carrier : "UPS") === c ? "selected" : ""}>${c}</option>`).join("")}</select></label><label for="sn">Tracking number<input id="sn" value="${esc((a && a.tracking_number) || "")}" autocomplete="off" placeholder="1Z..."></label><label for="sd">Date shipped<input id="sd" type="date" value="${esc((a && a.ship_date) || "")}"></label><label for="se">Expected delivery<input id="se" type="date" value="${esc((a && a.expected_delivery) || "")}"></label>${a ? `<label for="sv">Delivered on (leave blank while in transit)<input id="sv" type="date" value="${esc(a.delivered_date || "")}"></label>` : ""}</div></fieldset>`;
export const shipVals = (f) => { const n = f.sn ? f.sn.value.trim().toUpperCase() : ""; const c = f.sc ? f.sc.value : ""; return f.sn ? { carrier: n || (f.sd && f.sd.value) ? (guessCarrier(n) && c === "UPS" ? guessCarrier(n) : c) : "", tracking_number: n, ship_date: f.sd ? f.sd.value : "", expected_delivery: f.se ? f.se.value : "", ...(f.sv ? { delivered_date: f.sv.value } : {}) } : {}; };
export const shipLine = (a) => { if (!a.tracking_number && !a.ship_date && !a.expected_delivery) return ""; const u = trackUrl(a.carrier, a.tracking_number); return `<dt>Shipping</dt><dd>${esc(a.carrier || "")}${a.tracking_number ? ` · ${u ? `<a href="${u}" target="_blank" rel="noopener">${esc(a.tracking_number)} ↗</a>` : `<span class="mono">${esc(a.tracking_number)}</span>`}` : ""}</dd>${a.ship_date ? `<dt>Shipped</dt><dd>${fmt(a.ship_date)}</dd>` : ""}${a.expected_delivery ? `<dt>Expected delivery</dt><dd>${fmt(a.expected_delivery)}</dd>` : ""}<dt>Delivery</dt><dd>${a.delivered_date ? `Delivered ${fmt(a.delivered_date)}` : "In transit"}</dd>`; };
export const recFields = (a, fresh) => `<fieldset class="ship"><legend>Recovery details</legend><div class="ship2"><label for="rm">How it comes back<select id="rm">${REC_METHODS.map((m) => `<option ${(!fresh && a.recovery_method ? a.recovery_method : "Prepaid return label") === m ? "selected" : ""}>${m}</option>`).join("")}</select></label><label for="rd">Return due by<input id="rd" type="date" value="${esc(!fresh && a.recovery_due ? a.recovery_due : plusDays(14))}"></label><label for="rc">Return carrier<select id="rc">${CARRIERS.map((c) => `<option ${(!fresh && a.recovery_carrier ? a.recovery_carrier : "UPS") === c ? "selected" : ""}>${c}</option>`).join("")}</select></label><label for="rt">Return tracking number<input id="rt" value="${esc(!fresh ? a.recovery_tracking || "" : "")}" autocomplete="off" placeholder="${fresh ? "Required, e.g. 1Z..." : "1Z..."}"></label></div></fieldset>`;
export const recVals = (f) => { if (!f.rm) return {}; const n = f.rt.value.trim().toUpperCase(); const c = f.rc.value; return { recovery_method: f.rm.value, recovery_due: f.rd.value, recovery_carrier: n ? (guessCarrier(n) && c === "UPS" ? guessCarrier(n) : c) : c, recovery_tracking: n }; };
export const recLine = (a) => { if (a.status !== "Unreturned" || !(a.recovery_requested || a.recovery_due || a.recovery_tracking)) return ""; const u = trackUrl(a.recovery_carrier, a.recovery_tracking); return `<dt>Recovery</dt><dd>${esc(a.recovery_method || "Requested")}${a.recovery_requested ? ` · since ${fmt(a.recovery_requested)}` : ""}</dd>${a.recovery_due ? `<dt>Return due</dt><dd style="${a.recovery_due < today() ? "color:var(--bad);font-weight:700" : ""}">${fmt(a.recovery_due)}</dd>` : ""}${a.recovery_tracking ? `<dt>Return tracking</dt><dd>${esc(a.recovery_carrier || "")} · ${u ? `<a href="${u}" target="_blank" rel="noopener">${esc(a.recovery_tracking)} ↗</a>` : `<span class="mono">${esc(a.recovery_tracking)}</span>`}</dd>` : ""}`; };
