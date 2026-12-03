// In-app Help: a chatbot that answers only questions about the Asset Inventory app,
// grounded in the GUIDE below, with step-by-step directions and a "Take me there" button.

export const PAGES = {
  overview: "Overview (called Board in design B, Workbench in design C)",
  projects: "Project totals",
  instock: "In stock",
  stock: "In stock assets",
  assets: "Assets",
  people: "People",
  scan: "Scan in / out (called Scan in design B)",
  export: "Export to Excel (called Export in design B)",
  quality: "Data quality",
  admin: "Settings",
  help: "Help",
};

// Each topic: id, title, page to open, keywords for the offline fallback, steps, notes.
export const GUIDE = [
  { id: "tour", title: "What each page does", page: "overview", k: "pages menu navigate where find overview tour start what can app do",
    steps: ["Overview shows totals by entity and status, what needs action, and stock against company-wide targets. Click any number to open those devices.", "Project totals shows totals by device type and by entity (Infinx Inc, Infinx Solutions, Ni2, MRA, Glidian and any you add).", "In stock shows what is available to assign right now, with red REORDER when a type drops to its alert level.", "Assets is the full device list with search and filters. Click a device to act on it.", "People shows what each person has. Search by email, name or hostname.", "Scan in / out is for barcode scanners: Receive, Assign, Return and Audit.", "Export to Excel downloads All_Region_Asset_Report.xlsx in the original layout.", "Settings (admins) has the app design, Excel import, stock targets and alerts, and the editable lists."],
    notes: "In design B the menu is across the top: Board, Assets, People, Scan, Export, Project totals, In stock, Settings, Help. In design A it is the left menu." },
  { id: "entity", title: "Show one entity only", page: "overview", k: "entity filter ni2 mra glidian infinx solutions inc only one company project switch",
    steps: ["Click the entity name in the row of buttons at the top of the page (All entities, Infinx Inc, Infinx Solutions, Ni2, MRA, Glidian).", "Every page now shows only that entity's devices.", "Click 'All entities' to see everything again."],
    notes: "In design A you can also click an entity card on the Overview. Design B's Board shows one card per entity." },
  { id: "search", title: "Find a device", page: "assets", k: "find search device laptop tag hostname serial mac ticket look up where is locate",
    steps: ["Type the tag, hostname, serial number, MAC, person's name, email or ticket number in the search box at the top and press Enter.", "The Assets page opens with the matching devices.", "Use the 'All types' and 'All statuses' filters to narrow the list.", "Click a row to open the device panel with its details, linked monitors, actions and history."],
    notes: "Search ignores upper/lower case. The list shows 100 devices at a time; click 'Show more' for the rest." },
  { id: "person", title: "See what a person has", page: "people", k: "person user employee has assigned what does have equipment kit email look up who",
    steps: ["Open People.", "Type the person's email, name or a hostname in the search box.", "Click their name in the list.", "Their card shows every device they have right now, with tag, serial, date and status. Click a device to open it."],
    notes: "In design B you can also use the round 'Find a person, hostname or serial' box at the top." },
  { id: "assign", title: "Assign a device to someone", page: "assets", k: "assign allocate give issue device laptop to user person new hire reassign",
    steps: ["Find the device on Assets (search its tag) and click it.", "Click 'Assign' (or 'Reassign' if someone already has it).", "Type the person's email. Pick it from the suggestions, or type a new email and fill in 'Name' for someone new.", "Enter the service request ticket and pick the signed allocation form status.", "Click 'Confirm'. The device becomes Allocated, and its linked monitors go with it."],
    notes: "Shortcut: on People, open the person and click 'Assign device', then enter or scan the tag. For many devices, use Scan in / out in Assign mode." },
  { id: "assignscan", title: "Assign several devices by scanning", page: "scan", k: "scan assign many multiple bulk barcode scanner give batch",
    steps: ["Open Scan in / out and click 'Assign' at the top.", "Click the scan box and scan each device's barcode (or type the tag and press Enter).", "When you're done, click 'Assign to a person'.", "Enter the person's email, ticket and form status, then click 'Assign'."],
    notes: "Assign mode doesn't change anything until you click 'Assign to a person'." },
  { id: "return", title: "Return a device to stock", page: "assets", k: "return back stock returned give back collect from user employee received",
    steps: ["Find the device on Assets and click it.", "Click 'Return to stock'.", "Add a note if you like, then click 'Confirm'.", "The device is In Stock, the person is removed, and history records who returned it."],
    notes: "To return many at once, use Scan in / out in Return mode and scan each device." },
  { id: "receive", title: "Receive new stock by scanning", page: "scan", k: "receive receiving new stock shipment box delivery arrived scan in barcode check in",
    steps: ["Open Scan in / out and keep 'Receive' selected.", "Click the big scan box and scan each barcode. A USB scanner presses Enter for you.", "Green ✓ = marked In Stock. Amber ! = already scanned this session. Red ? = unknown tag.", "For a red unknown tag, press N to add it as a new asset with that tag filled in."],
    notes: "The Scan list shows everything scanned in this session. Scanned the wrong device? Click Delete on its row: it's removed from the list, and a Receive or Return scan is undone (the device goes back to what it was before). In Assign mode, Delete just takes it off the assignment list." },
  { id: "unknown", title: "Scanner says unknown tag", page: "scan", k: "unknown tag red not found scan error question mark new barcode press n",
    steps: ["Red ? means no device has that tag or serial yet.", "Press N (or click 'Add asset' on In stock or Assets) to add it.", "The tag is already filled in. Pick the type and entity, add serial and model, then click 'Add to inventory'."],
    notes: "Check the tag first: a typo in the sheet, such as an extra space, also shows as unknown." },
  { id: "duplicate", title: "Scanner says already scanned", page: "scan", k: "duplicate amber already scanned twice same scan warning",
    steps: ["Amber ! means you scanned the same device twice in this session.", "Nothing changed the second time, so you can carry on."],
    notes: "" },
  { id: "add", title: "Add a new asset (or many at once)", page: "instock", k: "add new asset device create enter headset camera dock bulk quantity purchase bought",
    steps: ["Open In stock or Assets and click 'Add asset'.", "Pick the device type and entity.", "Enter the tag, or leave it blank to auto-number (for example INFXHOU-HS-0001).", "Enter the serial (optional for items without one) and make/model.", "For bulk items like headsets, set Quantity (up to 200).", "Click 'Add to inventory'. They appear as In Stock."],
    notes: "If the type isn't listed (Camera, Dock, Keyboard...), an admin adds it first in Settings › Lists › Device types." },
  { id: "type", title: "Add a new device type (Camera, Dock...)", page: "admin", k: "device type new category camera dock keyboard mouse add type kind",
    steps: ["Open Settings (admins only).", "In 'Lists', type the new type in the Device types box, for example Camera.", "Click 'Add device type'.", "It now appears in Add asset, In stock, filters and stock targets (set how many each user needs)."],
    notes: "" },
  { id: "entityadd", title: "Add a new entity (e.g. Medistreams)", page: "admin", k: "entity add new company medistreams subsidiary project",
    steps: ["Open Settings (admins only).", "In 'Lists', type the name in the Entities box, for example Medistreams.", "Click 'Add entity'.", "It appears in the entity filter, Overview, Project totals and In stock, starting with 0 devices."],
    notes: "" },
  { id: "edit", title: "Edit a device's details or fix its entity", page: "assets", k: "edit change fix correct details entity tag serial model typo unassigned wrong mac condition update",
    steps: ["Find the device on Assets and click it.", "Click 'Edit details'.", "Change the tag, serial, type, entity, model, MAC, condition or notes.", "Click 'Confirm'. The change is recorded in the device's history."],
    notes: "To fix the Unassigned devices: on Assets click the 'Unassigned' entity button at the top, open each device, click 'Edit details' and pick the right entity." },
  { id: "repair", title: "Send a device to repair (and back)", page: "assets", k: "repair broken damaged rma warranty depot fix send back from repair",
    steps: ["Open the device from Assets and click 'Send to repair'.", "Type the reason (required), for example 'Screen cracked, sent to Dell depot', and click 'Confirm'.", "When it comes back, open it again and click 'Back to stock'."],
    notes: "Devices in repair show in 'Needs action' on the Overview." },
  { id: "lost", title: "Mark a device lost, found or written off", page: "assets", k: "lost stolen missing found write off police",
    steps: ["Open the device and click 'Mark lost'.", "Type what happened (required) and click 'Confirm'.", "If it turns up, open it and click 'Found · back to stock'.", "If it won't come back, click 'Write off' to decommission it."],
    notes: "" },
  { id: "offboard", title: "Offboard someone / recover their equipment", page: "people", k: "offboard terminate leaver leaving quit fired recovery pending unreturned collect equipment termination",
    steps: ["Open People and search for the person.", "Click 'Offboard'. Every device they have becomes Recovery pending (Unreturned).", "When each device comes back, scan it in Return mode on Scan in / out, or open it and click 'Recovered'.", "If a device never comes back, open it and click 'Mark lost'."],
    notes: "For one device only, open it and click 'Recovery pending'. Recovery pending devices show in 'Needs action' (Recover from leavers)." },
  { id: "disable", title: "Disable or re-enable a device", page: "assets", k: "disable disabled lock locked intune compliance block re-enable enable",
    steps: ["Open the device and click 'Disable'.", "Type the reason (required), for example 'Locked in Intune pending review', and click 'Confirm'.", "To bring it back, open it and click 'Re-enable'. It returns to In Stock."],
    notes: "" },
  { id: "decom", title: "Decommission (retire) a device", page: "assets", k: "decommission retire dispose disposal recycle wipe destroy end of life eol",
    steps: ["Open the device and click 'Decommission'.", "Pick the data wipe / disposal record (drive wiped with certificate, drive destroyed by vendor, or returned to lessor).", "Type the reason (required) and click 'Confirm'.", "It moves to Retired, is removed from the person, and stays on record for audits."],
    notes: "Retired devices count in the Retired column of the Excel summary." },
  { id: "monitors", title: "Monitors linked to a laptop or desktop", page: "assets", k: "monitor monitors linked attached dual screens computer workstation slot",
    steps: ["Open a laptop or desktop: 'Linked monitors' lists the monitors that sit with it. Click one to open it.", "Open a monitor: 'Attached to' shows its computer.", "When you assign the computer, its linked monitors are assigned to the same person automatically."],
    notes: "Monitors are their own devices in the app, so they can be counted, repaired or retired separately. In the Excel export they go back into the Monitor No. 1–3 columns." },
  { id: "history", title: "See a device's history", page: "assets", k: "history audit log who changed when trail timeline",
    steps: ["Open the device from Assets.", "Scroll to 'History' in the panel. It lists every assignment, return, repair and status change with date and who did it, newest first."],
    notes: "Imported devices start with 'Imported from All_Region_Asset_Report (sheet row N)'." },
  { id: "instock", title: "What's available in stock / reorder alerts", page: "instock", k: "in stock available low minimum how many spare reorder below target alert buffer used docking station headset",
    steps: ["Open In stock.", "The top shows total available, how many device types need a reorder, and the stock policy.", "Each tile shows a device type, the count in stock across all entities, its target, the alert level and a bar of how much of the buffer is used. Red REORDER means stock is at or below the alert level, and the tile says about how many to order.", "The table at the bottom shows where the spare devices sit by entity, with Total, Target, Alert at and Status.", "Click a device type (tile or row) to see or change its count. To hand devices out, use In stock assets."],
    notes: "Stock is company-wide because it's bought in bulk and shared by all entities. When any type needs a reorder, a red 'Reorder needed' bar shows at the top of every page, and the people listed in Settings get one email when it first drops." },
  { id: "typestock", title: "Change the stock count for a device type (laptops, monitors...)", page: "instock", k: "click laptop monitor type stock count number change manually adjust received bought total quantity increase decrease",
    steps: ["Open In stock.", "Click the device type: its tile, or its row in the table (for example Laptop).", "The Laptop page shows the company-wide count in a big box, with the target, alert level and where the stock sits by entity.", "Type the new number, or use − and +.", "Add a note if you like (for example the PO number) and click 'Save count'."],
    notes: "The count is one company total. New units go in as Company stock and take the person's entity when they are assigned. Raising the count adds untagged devices that show as 'No tag' in In stock assets; tag them when they arrive. Lowering it removes untagged ones only (admins). Tagged devices are never removed by count: mark them Lost, Disabled or Decommissioned instead. Assigning a device lowers the count by itself." },
  { id: "stocklist", title: "Assign spare devices to a new hire or current user (In stock assets)", page: "stock", k: "in stock assets list spare available new hire onboarding assign reassign current user give laptop headset dock monitor out of stock",
    steps: ["Open In stock assets in the menu.", "Use the type buttons (Laptop, Monitor, Headset...) or the filter box to find the devices.", "Tick the devices to hand out, for example a laptop, a docking station, a headset and 2 monitors.", "For someone new, click 'Assign to new hire' and enter their name, work email, entity, department, title and location. For someone already in the app, click 'Assign to a current user' and pick their email.", "If one device has no tag yet, type its tag in the box that appears.", "Add the ticket number and allocation form status, then click Assign."],
    notes: "Assigned devices change to Allocated, leave stock and the counts update immediately. The new hire is added to People." },
  { id: "shipping", title: "Assigned date, assigned by, ticket and shipping / tracking", page: "assets", k: "assigned date assigned by who when ticket service desk tracking number ups fedex usps shipped ship date expected delivery shipment package track transit delivered late overview",
    steps: ["When you assign a device, the app records the assigned date (today) and who assigned it (you) automatically.", "In the assign form, enter the service desk ticket. If the device is being shipped, fill in Shipping: carrier, tracking number, date shipped and expected delivery.", "To add or change tracking later, open the device and click 'Shipping / tracking', then Confirm.", "The device panel shows Assigned date, Assigned by, Service desk ticket and Shipping. Click the tracking number to open the carrier's tracking page.", "Every shipment that isn't delivered yet is listed at the top of the Overview in 'Shipments and recoveries' as a → Shipment row, marked Late or Due today when the expected date has passed or is today. Recoveries from leavers are in the same list.", "When it arrives, click 'Mark delivered' on the Overview, or set 'Delivered on' in the device's Shipping / tracking form. It then leaves the list.", "Reminder emails: the day before the expected delivery, and again if the date passes without 'Mark delivered', the person who assigned it (and anyone listed in Settings > Shipping and recovery reminders) gets an email. Recoveries get the same reminders for the return due date."],
    notes: "UPS numbers starting with 1Z are recognised automatically. Linked monitors get the same shipping details. Returning a device to stock clears its assignment and shipping details; the history keeps them." },
  { id: "recovery", title: "Recover devices from a leaver (Recovery pending)", page: "overview", k: "recovery pending recover leaver offboard return box label unreturned overdue tracking back terminated quit",
    steps: ["Open the device and click 'Recovery pending' (or, on People, click 'Offboard' to do it for everything the person has).", "Fill in Recovery details: how it comes back (prepaid label, recovery box, drop-off, courier), the return due date (2 weeks by default), and the return tracking number (required unless the person drops it off at the office). Add the reason, then Confirm. Linked monitors are included.", "The return now appears on the Overview in 'Shipments and recoveries' as a ← Recovery row, next to outgoing → Shipment rows, with how long it has been, the due date, and Overdue, Due soon or On the way back.", "When the label or tracking number comes later, open the device and click 'Recovery / tracking'.", "When the devices arrive, click 'Mark recovered' on the Overview (or scan them in Return mode). They go back to In stock and leave the list."],
    notes: "Every step is saved in each device's history. If a device never comes back, open it and click 'Mark lost'." },
  { id: "cellcount", title: "Edit the in-stock number for one entity", page: "instock", k: "edit number cell table in stock by entity type count change manually entity infinx ni2 mra glidian total update",
    steps: ["Open In stock and scroll to 'In stock by entity'.", "Click the number for the device type and entity, for example Headset under Infinx Inc.", "Type the current count and press Enter (or click away). Esc cancels.", "The Total column, the Total row, the tiles and the reorder alerts update right away."],
    notes: "Raising a number adds that many untagged units at that entity (they show as 'No tag' in In stock assets until you tag them). Only admins can lower a number, and only untagged units can be removed that way; mark tagged devices Lost, Disabled or Decommissioned instead. Every change is logged." },
  { id: "mins", title: "Change stock targets and alerts", page: "admin", k: "minimum minimums threshold reorder level low set alert target edit override custom buffer percent users per user email notify docking headset monitor",
    steps: ["Open Settings (admins only).", "In 'Stock targets and alerts', check Company users: it is counted automatically from People (everyone with a device assigned) and changes as you assign and recover devices. Set the percent to keep in stock (10%) and when to alert (50% used).", "In the table, set how many of each device type one user needs (Laptop 1, Docking Station 1, Headset 1, Monitor 2). Leave 0 for types without a target.", "Add the email addresses that should get reorder alerts, separated by commas.", "Click 'Save stock policy'. Targets, alerts and the red banner update right away."],
    notes: "Example: 860 users with devices × 10% = 86 laptops to keep in stock; the alert fires when 50% is used, at 43 left. Monitors are 2 per user, so the target is 172 and the alert is at 86. To set your own numbers, type them in the Target and Alert at boxes (for example MacBook target 10, alert at 5) and click Save stock policy. Clear a box to go back to the default shown in grey." },
  { id: "projects", title: "Project totals", page: "projects", k: "project totals entity totals per company how many laptops desktops monitors macbooks total count",
    steps: ["Open Project totals.", "The top tiles show totals by device type (laptops, desktops, MacBooks, monitors...) with allocated vs in stock and the split by entity.", "The cards show each entity's totals and people count.", "The table shows each entity by device type with its share of all devices."],
    notes: "It counts Allocated and In Stock devices. Monitors count as their own devices, so totals are higher than the sheet's row count." },
  { id: "export", title: "Export to Excel", page: "export", k: "export excel download spreadsheet xlsx report all_region_asset_report management summary",
    steps: ["Open Export to Excel.", "Click 'Download .xlsx'.", "You get All_Region_Asset_Report with 3 tabs: Summary For Management, Summary and US Master Inventory, with the original 37 columns and header colors."],
    notes: "Rows you haven't changed in the app come out exactly as they were in the original sheet. The export always includes every entity." },
  { id: "import", title: "Import the Excel file", page: "admin", k: "import upload load excel spreadsheet sheet replace reload refresh data",
    steps: ["Open Settings (admins only).", "In 'Import from Excel', click 'Choose file' and pick the All_Region_Asset_Report workbook.", "If data is already loaded, tick 'Replace everything that is loaded now'. This replaces all devices and people.", "Click 'Import' and wait for the progress bar to finish."],
    notes: "Each device's entity comes from the Projects column, or Company when Projects is blank, or Unassigned when both are blank. Re-importing removes history made in the app, so only re-import to start over." },
  { id: "design", title: "Change the app design (A, B, C)", page: "admin", k: "design theme look skin layout change switch polaris board workbench dark",
    steps: ["Open Settings (everyone can do this).", "Under 'Your design and theme', click A · Polaris workspace, B · Entity board or C · Scan workbench.", "Under 'Light or dark', pick Match my computer, Light or Dark.", "The app switches right away, only for you. Your choice is saved to your account, so it follows you to other computers."],
    notes: "Each person picks their own; nobody else's view changes. Light/Dark applies to design A; design B is always light and design C is always dark. Admins can also set the team default design for people who haven't picked one. Data, pages and the export are the same in every design." },
  { id: "statuses", title: "What the statuses mean", page: "overview", k: "status statuses meaning what is allocated in stock unreturned recovery disabled decommissioned retired lost repair",
    steps: ["In Stock: available to assign.", "Allocated: with a person.", "Under Repair: at a vendor or depot.", "Lost: missing or stolen.", "Unreturned (Recovery pending): a leaver still has it.", "Disabled: locked out of use but recoverable.", "Decommissioned (Retired): gone for good, kept on record with the wipe or disposal note."],
    notes: "" },
  { id: "access", title: "Who can do what / give someone access", page: "admin", k: "access permission permissions admin role user invite add team member login sign in who can settings allowed",
    steps: ["Everyone on the IT team can search, assign, return, scan, add assets, edit details and export.", "Only admins can change Settings: import, stock targets and alerts, reminders, entities and device types. Everyone can pick their own design and light/dark theme.", "To give a teammate access, the app owner invites them from the app's Users page in Base44. The app is invite-only."],
    notes: "" },
  { id: "overviewclick", title: "Open the devices behind any number", page: "overview", k: "click number tile cell drill down open devices behind count",
    steps: ["On Overview, Project totals or In stock, click any number, tile or table cell.", "Assets opens, filtered to exactly those devices."],
    notes: "" },
  { id: "audit", title: "Audit what's on site", page: "scan", k: "audit verify physical count inventory check on site confirm",
    steps: ["Open Scan in / out and click 'Audit'.", "Scan each device you can see.", "Each scan is recorded as verified on site in the device's history. Nothing else changes."],
    notes: "" },
  { id: "quality", title: "Find and fix bad data", page: "quality", k: "data quality clean up fix bad wrong dates format emails duplicate tags serials repeated mismatch",
    steps: ["Open Data quality under Records in the menu.", "Each card lists one kind of problem: dates not in a standard format, emails that don't look right, tags or serial numbers used twice, and devices whose status doesn't match who has them.", "To convert readable dates like 8.17.26 to 2026-08-17 in one step, click 'Fix N dates' and confirm.", "For anything else, click the device's tag to open it, then use 'Edit details' or the right action to correct it."],
    notes: "Fixing dates is all or nothing, and each device's history records the change. Viewers can see the page but can't fix anything." },
];

const STOP = new Set("a an the to of in on for and or is are do does how can i my we our it this that with what where who when which be by from at as".split(" "));
const words = (s) => (s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w));
const BAGS = GUIDE.map((t) => new Set(words(t.k + " " + t.title)));
const DF = {}; BAGS.forEach((b) => b.forEach((w) => { DF[w] = (DF[w] || 0) + 1; }));
// questions clearly outside the app never match a guide
const OFF = /\b(python|javascript|script|code|coding|weather|news|joke|recipe|password reset|reset (my )?password|windows update|outlook|teams|vpn|printer driver|stock market|bitcoin|translate|poem|email draft)\b/i;
export function localAnswer(q) {
  if (OFF.test(q || "")) return null;
  const qs = words(q); if (!qs.length) return null;
  let best = null, bestScore = 0;
  GUIDE.forEach((t, i) => {
    const hay = BAGS[i];
    // rare words (e.g. "decommission") count more than common ones (e.g. "laptop")
    let s = 0; qs.forEach((w) => { if (hay.has(w)) s += 2 / DF[w]; else { const h = [...hay].find((x) => x.length > 3 && w.length > 3 && (x.startsWith(w) || w.startsWith(x))); if (h) s += 1 / DF[h]; } });
    if (s > bestScore) { bestScore = s; best = t; }
  });
  if (!best || bestScore < 0.5) return null;
  return { in_scope: true, answer: best.title + ".", steps: best.steps, page: best.page, tip: best.notes || "" };
}

function guideText() {
  return GUIDE.map((t) => `## ${t.title} [page: ${t.page}]\n${t.steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}${t.notes ? "\nNote: " + t.notes : ""}`).join("\n\n");
}

export function buildPrompt({ question, history, context }) {
  return `You are the Help assistant inside "Asset Inventory", an internal web app the Infinx IT team uses to track laptops, desktops, MacBooks, monitors, headsets, printers and other devices across the entities Infinx Inc, Infinx Solutions, Ni2, MRA and Glidian.

RULES
- Answer ONLY questions about using this app or about the inventory numbers given in LIVE COUNTS. Use only the APP GUIDE and LIVE COUNTS below.
- If the question is about anything else (general IT advice, other software, people, news, coding, chit-chat), set in_scope to false and leave steps empty. Do not answer it.
- Never invent buttons, pages or features that are not in the guide. If the guide doesn't cover it, say the app doesn't do that yet and set in_scope to true.
- Give step-by-step directions whenever there is something to do: put each action in "steps", short and imperative, with exact button names in single quotes as written in the guide.
- "answer" is 1–2 plain sentences. "page" is the page key where the steps start (one of: ${Object.keys(PAGES).join(", ")}), or "" if none.
- "tip" is optional: one short extra hint from the guide's Note lines, or "".
- If an action is admin-only and the user is not an admin, say so in the answer.
- For number questions, answer from LIVE COUNTS only and say which entity or status the number covers.
- Menu names depend on the design. Current design: ${context.skin} (A = left menu; B = top tabs where Overview is 'Board', Scan in / out is 'Scan', Export to Excel is 'Export'; C = dark top bar).

USER
Role: ${context.role}. They are on the "${context.page}" page.

LIVE COUNTS (devices by entity, type and status)
${context.counts}

APP GUIDE
${guideText()}

CONVERSATION SO FAR
${history.map((m) => `${m.who === "me" ? "User" : "Help"}: ${m.text}`).join("\n") || "(none)"}

User question: ${question}`;
}

export const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    in_scope: { type: "boolean" },
    answer: { type: "string" },
    steps: { type: "array", items: { type: "string" } },
    page: { type: "string" },
    tip: { type: "string" },
  },
  required: ["in_scope", "answer", "steps", "page"],
};

export const SUGGESTED = ["How do I assign a laptop to a new hire?", "How do I receive a box of new laptops?", "Someone is leaving. How do I get their equipment back?", "How many laptops are in stock for Ni2?", "How do I add headsets or cameras?", "How do I export the Excel report?"];
export const OUT_OF_SCOPE = "I can only help with the Asset Inventory app: finding, assigning, returning, scanning, adding and exporting devices. Try asking how to do something in the app.";
