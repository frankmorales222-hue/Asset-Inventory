// Browser tests of the main day-to-day workflows, against the real server and built app.
// Run with: npm run build && npm run test:e2e
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startApp, api, waitFor } from "./harness.js";

let app, page, call;
const PW = "password123";

const assetByTag = async (tag) => (await call("/entities/Asset?q=" + encodeURIComponent(JSON.stringify({ tag })))).data[0];
const until = (fn, what) => waitFor(fn, what, 10000);
// Closes any open side panel, then switches page the way the menu does.
async function go(hash) {
  if (await page.locator("#layer .panel").count()) await page.keyboard.press("Escape");
  await page.goto(app.base + "/#" + hash);
}
async function openAsset(tag) {
  await go("assets");
  await page.fill("#q", tag);
  await page.locator("tr[data-asset]", { hasText: tag }).first().click();
  await page.waitForSelector(".panel [data-do=edit]");
}
async function toast(text) { await page.locator(".toast", { hasText: text }).first().waitFor({ timeout: 10000 }); }

before(async () => {
  app = await startApp();
  page = await app.newPage();
  page.setDefaultTimeout(10000);
  call = api(page);
});
after(async () => { await app?.stop(); });

test("first run: create the admin account and land on the app", async () => {
  await page.goto(app.base + "/");
  await page.waitForSelector(".gate form");
  await page.fill("[name=full_name]", "Alex Admin");
  await page.fill("[name=email]", "admin@example.com");
  await page.fill("[name=password]", PW);
  await page.fill("[name=password2]", PW);
  await page.click("button[type=submit]");
  await page.waitForSelector("#who .acct");
  assert.equal((await call("/me")).data.role, "admin");

  // Seed a small inventory through the API, then load it in the app.
  await call("/entities/Person", { method: "POST", body: [
    { name: "Pat Lee", email: "pat@example.com", entity: "Infinx Inc" },
    { name: "Sam Roy", email: "sam@example.com", entity: "Ni2" },
  ] });
  await call("/entities/Asset", { method: "POST", body: [
    { tag: "LP-1001", type: "Laptop", status: "Allocated", entity: "Infinx Inc", serial: "SN1", person_email: "pat@example.com", person_name: "Pat Lee", since: "2026-01-05" },
    { tag: "LP-1002", type: "Laptop", status: "In Stock", entity: "Infinx Inc", serial: "SN2" },
    { tag: "MO-2001", type: "Monitor", status: "In Stock", entity: "Infinx Inc", serial: "SN3" },
    { tag: "MO-2002", type: "Monitor", status: "In Stock", entity: "Infinx Inc", serial: "SN4" },
  ] });
  await page.reload();
  await go("assets");
  await page.locator("tr[data-asset]", { hasText: "LP-1002" }).waitFor();
});

test("add an asset", async () => {
  await go("assets");
  await page.click("[data-addasset]");
  await page.selectOption("#na-type", "Laptop");
  await page.fill("#na-tag", "lp-1003");
  await page.fill("#na-ser", "sn5");
  await page.fill("#na-model", "Dell 5440");
  await page.click("#naf button[type=submit]");
  await toast("LP-1003 added");
  const a = await until(() => assetByTag("LP-1003"), "the new asset");
  assert.equal(a.status, "In Stock"); assert.equal(a.serial, "SN5"); assert.equal(a.model, "Dell 5440");
});

test("assign a device, then return it to stock", async () => {
  await openAsset("LP-1002");
  await page.click(".panel [data-do=assign]");
  await page.fill("#fp", "sam@example.com");
  await page.fill("#ft", "INC-42");
  await page.click("#af button[type=submit]");
  await toast("updated and logged in history");
  let a = await assetByTag("LP-1002");
  assert.equal(a.status, "Allocated"); assert.equal(a.person_email, "sam@example.com"); assert.equal(a.ticket, "INC-42"); assert.equal(a.assigned_by.length > 0, true);
  await until(async () => (await call("/entities/AssetEvent?q=" + encodeURIComponent(JSON.stringify({ asset_id: a.id, action: "Assigned" })))).data.length === 1, "the Assigned history entry");

  await page.click(".panel [data-do=return]");
  await page.click("#af button[type=submit]");
  await toast("updated and logged in history");
  a = await assetByTag("LP-1002");
  assert.equal(a.status, "In Stock"); assert.equal(a.person_email || "", "");
  await page.locator(".panel .tl li", { hasText: "back in stock" }).first().waitFor();
});

test("edit details is saved and shows in history", async () => {
  await openAsset("MO-2001");
  await page.click(".panel [data-do=edit]");
  await page.fill("#e-model", "Dell P2422H");
  await page.fill("#fr", "label was wrong");
  await page.click("#af button[type=submit]");
  await toast("updated and logged in history");
  assert.equal((await assetByTag("MO-2001")).model, "Dell P2422H");
  await page.locator(".panel .tl li", { hasText: "model: — → Dell P2422H" }).first().waitFor();
});

test("a status change without a reason is refused", async () => {
  await openAsset("MO-2002");
  await page.click(".panel [data-do=repair]");
  await page.click("#af button[type=submit]");
  assert.equal(await page.$eval("#fr", (el) => el.validationMessage.length > 0), true);
  assert.equal((await assetByTag("MO-2002")).status, "In Stock");
  await page.keyboard.press("Escape");
});

test("offboard a person: their devices go to recovery pending", async () => {
  await go("people");
  await page.fill("#q", "pat@example.com");
  await page.locator("[data-person]", { hasText: "Pat Lee" }).click();
  await page.click("[data-offboard]");
  await toast("set to Recovery pending for Pat Lee");
  const a = await assetByTag("LP-1001");
  assert.equal(a.status, "Unreturned"); assert.ok(a.recovery_due);
});

test("group action: move selected in-stock devices to another entity", async () => {
  await go("stock");
  for (const tag of ["MO-2001", "MO-2002"]) await page.locator("tr[data-asset]", { hasText: tag }).locator(".stkcb").check();
  await page.click("[data-bulk=move]");
  await page.selectOption("#bk-ent", "Ni2");
  await page.click("#bkf button[type=submit]");
  await toast("2 device(s) updated");
  assert.equal((await assetByTag("MO-2001")).entity, "Ni2");
  assert.equal((await assetByTag("MO-2002")).entity, "Ni2");
});

test("group action: if one device changed elsewhere, none of them change", async () => {
  await page.reload();
  await go("stock");
  for (const tag of ["LP-1002", "LP-1003"]) await page.locator("tr[data-asset]", { hasText: tag }).locator(".stkcb").check();
  // another person edits LP-1003 after this page loaded it
  const stale = await assetByTag("LP-1003");
  await call(`/entities/Asset/${stale.id}`, { method: "PUT", body: { notes: "edited elsewhere", _expected_version: stale._version } });
  await page.click("[data-bulk=move]");
  await page.selectOption("#bk-ent", "Ni2");
  await page.click("#bkf button[type=submit]");
  await toast("Nothing was changed");
  assert.equal((await assetByTag("LP-1002")).entity, "Infinx Inc");
  assert.equal((await assetByTag("LP-1003")).entity, "Infinx Inc");
  assert.equal(await page.locator("#bkf").count(), 1, "the panel stays open to try again");
  await page.keyboard.press("Escape");
  await page.reload();
});

test("data quality lists bad values and fixes readable dates in one step", async () => {
  // legacy-style values, as found in the spreadsheet and the Base44 copy
  await app.seedLegacy("Asset", [
    { id: "dq1", tag: "DQ-1", type: "Laptop", status: "Allocated", entity: "Ni2", serial: "DUP-SN", person_email: "dana smith@example.com", person_name: "Dana Smith", since: "8.17.26" },
    { id: "dq2", tag: "DQ-2", type: "Laptop", status: "In Stock", entity: "Ni2", serial: "dup-sn", expected_delivery: "n\\a" },
    { id: "dq3", tag: "dq-1", type: "Monitor", status: "Allocated", entity: "Ni2", serial: "N/A" },
  ]);
  await page.reload();
  await go("quality");
  const cardOf = (title) => page.locator("section.card", { has: page.locator("h2", { hasText: title }) });
  await cardOf("Dates not in a standard format").locator("td", { hasText: "2026-08-17" }).waitFor();
  assert.equal(await cardOf("Dates not in a standard format").locator("tbody tr").count(), 2);
  await cardOf("Emails").locator("td", { hasText: "dana smith@example.com" }).waitFor();
  await cardOf("Tags used by more than one device").locator("td", { hasText: "DQ-1" }).first().waitFor();
  await cardOf("Serial numbers").locator("td", { hasText: "DUP-SN" }).waitFor();
  assert.equal(await cardOf("Serial numbers").locator("td", { hasText: "N/A" }).count(), 0, "placeholders aren't duplicates");
  await cardOf("Assignments").locator("td", { hasText: "nobody is recorded" }).waitFor();

  page.once("dialog", (d) => d.accept());
  await page.click("[data-fixdates]");
  await toast("1 date fixed");
  assert.equal((await assetByTag("DQ-1")).since, "2026-08-17");
  assert.equal((await assetByTag("DQ-2")).expected_delivery, "n\\a", "unreadable dates are left for a person");
  assert.equal(await cardOf("Dates not in a standard format").locator("tbody tr").count(), 1);
  // clicking a device opens it
  await cardOf("Emails").locator("[data-asset]").first().click();
  await page.waitForSelector(".panel [data-do=edit]");
  await page.keyboard.press("Escape");
});

test("Settings › Send test email says plainly when email isn't set up", async () => {
  await go("admin");
  await page.click("#testmail");
  await toast("Test email failed: Email isn't set up");
});

let exported;
test("export downloads a workbook with every device", async () => {
  await go("export");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#dl")]);
  assert.match(dl.suggestedFilename(), /^All_Region_Asset_Report - .*\.xlsx$/);
  exported = path.join(app.dataDir, "export.xlsx");
  await dl.saveAs(exported);
  assert.ok(fs.statSync(exported).size > 2000);
});

test("import the exported workbook back (replace everything)", async () => {
  const before = (await call("/entities/Asset")).data.filter((a) => !a.parent_tag).length;
  await go("admin");
  await page.setInputFiles("#xlfile", exported);
  await page.check("#xlreplace");
  const dialogs = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); d.accept(); });
  await page.click("#xlimport");
  await toast("Imported");
  assert.match(dialogs[0], /Import preview/);
  const after = (await call("/entities/Asset")).data;
  assert.ok(after.length >= before, `expected at least ${before} devices, got ${after.length}`);
  assert.ok(after.some((a) => a.tag === "LP-1003"));
  assert.ok((await call("/backups")).data.count >= 1, "a backup was taken before replacing");
});

test("a viewer can browse but not change anything", async () => {
  assert.equal((await call("/users", { method: "POST", body: { email: "view@example.com", full_name: "Vic Viewer", password: PW, role: "viewer" } })).status, 201);
  const vpage = await app.newPage();
  await vpage.goto(app.base + "/");
  await vpage.fill("[name=email]", "view@example.com");
  await vpage.fill("[name=password]", PW);
  await vpage.click("button[type=submit]");
  await vpage.waitForSelector("#who .acct");
  await vpage.goto(app.base + "/#assets");
  await vpage.locator("[role=status]", { hasText: "Read-only access" }).waitFor();
  assert.equal(await vpage.$eval("[data-addasset]", (b) => b.disabled), true);
  await vpage.locator("tr[data-asset]").first().click();
  await vpage.waitForSelector(".panel [data-do=edit]");
  assert.equal(await vpage.$eval(".panel [data-do=edit]", (b) => b.disabled), true);
  const id = (await api(vpage)("/entities/Asset")).data[0].id;
  assert.equal((await api(vpage)(`/entities/Asset/${id}`, { method: "PUT", body: { notes: "x" } })).status, 403);
  await vpage.context().close();
});

test("every page renders in every design without errors", async () => {
  const pages = ["overview", "projects", "instock", "stock", "assets", "people", "scan", "export", "quality", "admin", "help"];
  for (const skin of ["A", "B", "C"]) {
    await call("/me", { method: "PUT", body: { ui_skin: skin } });
    await page.reload();
    for (const p of pages) {
      await go(p);
      await page.waitForFunction((p) => document.documentElement.dataset.view === p && !document.querySelector("#view .loading") && document.querySelector("#view").children.length > 0, p);
    }
  }
  // the Help assistant answers from the built-in guide
  await go("help");
  await page.fill("#hq", "How do I return a laptop?");
  await page.click("#hf button[type=submit]");
  await page.locator(".hm.bot").nth(1).waitFor();
  // one device type's stock page and the scan workflow
  await go("instock");
  await page.locator("[data-stk]").first().click();
  await page.locator("[data-stkback]").first().waitFor();
  await go("scan");
  await page.click("[data-mode=Audit]");
  await page.fill("#scan", "LP-1003");
  await page.press("#scan", "Enter");
  await page.locator(".clist .res", { hasText: "Verified" }).waitFor();
});

test("no script errors in the browser", () => {
  // 401/403/409 responses and the logged conflict are expected by the tests above
  assert.deepEqual(app.errors.filter((e) => !/status of 40[139]|status of 503|This record changed/.test(e)), []);
});
