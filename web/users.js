// Account page: change your own password; admins also add, edit and remove users.
import "./inventory/inventory.css";
import "./auth.css";
import "./users.css";
import { api } from "./api.js";
import { showGate } from "./gate.js";
import { cleanupReport } from "./inventory/report.js";

const root = document.getElementById("root");
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const theme = () => {
  // Follow the light/dark and design choice the person made in the app.
  try {
    const t = me.ui_theme || "auto";
    document.documentElement.dataset.theme = t === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : t;
    document.documentElement.dataset.skin = me.ui_skin || "A";
  } catch { /* ignore */ }
};
let me;

async function load() {
  try { me = await api("/me"); }
  catch (e) { if (e.status !== 401) throw e; const st = await api("/status"); me = await showGate(root, { setup: st.setup }); }
  theme();
  render();
}

function flash(el, msg, ok) { el.textContent = msg; el.className = "msg " + (ok ? "ok" : "bad"); }

async function render() {
  const isAdmin = me.role === "admin";
  const users = isAdmin ? await api("/users") : [];
  root.innerHTML = `<div class="upage">
    <header><a href="/" class="back">← Back to Asset Inventory</a><span>Signed in as <b>${esc(me.full_name || me.email)}</b></span></header>
    ${isAdmin ? `<section class="card"><h2>Users</h2>
      <p class="count">Viewers can read and export. Inventory operators can manage devices. Admins can also change settings, import and delete records.</p>
      <div class="tbl"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr data-id="${esc(u.id)}"><td><input class="nm" value="${esc(u.full_name)}" aria-label="Name"></td><td>${esc(u.email)}</td>
        <td><select class="rl" aria-label="Role"><option value="viewer" ${u.role === "viewer" ? "selected" : ""}>Viewer (read only)</option><option value="user" ${u.role === "user" ? "selected" : ""}>Inventory operator</option><option value="admin" ${u.role === "admin" ? "selected" : ""}>Admin</option></select></td>
        <td class="acts"><button class="btn sv">Save</button><button class="btn pw">Reset password</button>${u.id === me.id ? "" : '<button class="btn del">Remove</button>'}</td></tr>`).join("")}
      </tbody></table></div><div class="msg" id="umsg"></div></section>
    <section class="card"><h2>Add a user</h2>
      <form id="add" class="grid">
        <label>Name<input name="full_name" required></label>
        <label>Email<input name="email" type="email" required></label>
        <label>Temporary password<input name="password" type="text" minlength="8" required autocomplete="off"></label>
        <label>Role<select name="role"><option value="user">Inventory operator</option><option value="viewer">Viewer (read only)</option><option value="admin">Admin</option></select></label>
        <div><button class="btn p" type="submit">Add user</button></div>
      </form><div class="msg" id="amsg"></div>
      <p class="count">Give them the temporary password; they can change it from <b>Password</b> after signing in.</p></section>
    <section class="card"><h2>Copy from Base44</h2>
      <p class="count">Brings your devices, people, history and settings over from the Base44 version of the app. You can run it again later; records already copied are updated, not duplicated.</p>
      <ol class="count steps"><li>Open Asset Inventory on Base44 and sign in.</li><li>Press <b>F12</b>, click <b>Console</b>, type <code>localStorage.getItem("base44_access_token")</code> and press Enter.</li><li>Copy the long value it shows (without the quotes) and paste it below.</li></ol>
      <form id="b44" class="grid">
        <label style="grid-column:1/-1">Base44 token<input name="token" type="password" autocomplete="off" required></label>
        <label class="chk"><input type="checkbox" name="users"> Also create a sign-in for each Base44 user</label>
        <div><button class="btn p" type="submit">Copy my data</button></div>
      </form><div class="msg" id="bmsg"></div><pre id="bout" class="count"></pre></section>
    <section class="card"><h2>Database backups</h2>
      <p class="count">Automatic backups run on startup, daily, and before Excel replacement. The newest 14 copies are kept in the data folder's backups directory.</p>
      <button class="btn" id="backup">Back up now</button><pre id="backupout" class="count" role="status">Loading backup status…</pre></section>
    <section class="card"><h2>Shipping and recovery reminders</h2>
      <p class="count">Reminders for shipments arriving tomorrow and overdue recoveries go out every morning when email is set up. Preview what today's run would send:</p>
      <div><button class="btn" id="dry">Preview today's reminders</button></div><pre id="dryout" class="count"></pre></section>` : ""}
    <section class="card" id="me"><h2>Change your password</h2>
      <form id="pwf" class="grid">
        <label>Current password<input name="current_password" type="password" autocomplete="current-password" required></label>
        <label>New password<input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
        <label>Confirm new password<input name="password2" type="password" autocomplete="new-password" required></label>
        <div><button class="btn p" type="submit">Change password</button></div>
      </form><div class="msg" id="pmsg"></div></section>
  </div>`;

  const pmsg = document.getElementById("pmsg");
  document.getElementById("pwf").addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    if (v.password !== v.password2) return flash(pmsg, "The new passwords don't match.");
    try { await api("/me", { method: "PUT", body: { current_password: v.current_password, password: v.password } }); flash(pmsg, "Password changed. Sign in again with the new one.", true); setTimeout(() => (location.href = "/"), 1500); }
    catch (x) { flash(pmsg, x.message); }
  });
  if (location.hash === "#me") document.getElementById("me").scrollIntoView();
  if (!isAdmin) return;
  const backupout = document.getElementById("backupout");
  const showBackup = async () => {
    try { const status = await api("/backups"); backupout.textContent = status.last ? `Last backup: ${new Date(status.last.created).toLocaleString()}\n${status.count} retained copies` : "No backups yet."; }
    catch (e) { backupout.textContent = e.message; }
  };
  await showBackup();
  document.getElementById("backup").addEventListener("click", async (e) => {
    e.target.disabled = true;
    try { await api("/backups", { method: "POST" }); await showBackup(); }
    catch (err) { backupout.textContent = err.message; }
    finally { e.target.disabled = false; }
  });

  const umsg = document.getElementById("umsg");
  root.querySelectorAll("tr[data-id]").forEach((tr) => {
    const id = tr.dataset.id;
    tr.querySelector(".sv").addEventListener("click", async () => {
      try { await api("/users/" + id, { method: "PUT", body: { full_name: tr.querySelector(".nm").value, role: tr.querySelector(".rl").value } }); flash(umsg, "Saved.", true); }
      catch (x) { flash(umsg, x.message); }
    });
    tr.querySelector(".pw").addEventListener("click", async () => {
      const pw = prompt("New password for this user (at least 8 characters):");
      if (!pw) return;
      try { await api("/users/" + id, { method: "PUT", body: { password: pw } }); flash(umsg, "Password reset. They'll need to sign in again.", true); }
      catch (x) { flash(umsg, x.message); }
    });
    tr.querySelector(".del")?.addEventListener("click", async () => {
      if (!confirm("Remove this user? Their devices and history stay.")) return;
      try { await api("/users/" + id, { method: "DELETE" }); render(); }
      catch (x) { flash(umsg, x.message); }
    });
  });
  document.getElementById("add").addEventListener("submit", async (e) => {
    e.preventDefault();
    const amsg = document.getElementById("amsg");
    try { await api("/users", { method: "POST", body: Object.fromEntries(new FormData(e.target)) }); render(); }
    catch (x) { flash(amsg, x.message); }
  });
  document.getElementById("b44").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, bmsg = document.getElementById("bmsg"), out = document.getElementById("bout"), btn = f.querySelector("button");
    btn.disabled = true; out.textContent = ""; flash(bmsg, "Copying… this can take a minute for a few thousand devices.", true);
    try {
      const r = await api("/import-base44", { method: "POST", body: { token: f.token.value, users: f.users.checked } });
      flash(bmsg, "Done. Your data is now in this app.", true);
      out.textContent = Object.entries(r.counts).map(([k, n]) => `${k}: ${n.toLocaleString()}`).join("\n") +
        (cleanupReport(r.cleanup) ? "\n\n" + cleanupReport(r.cleanup) : "") +
        (r.users.length ? "\n\nSign-ins created. Give each person their temporary password:\n" + r.users.map((u) => `${u.email}   ${u.password}   (${u.role})`).join("\n") : "");
      f.token.value = "";
    } catch (x) { flash(bmsg, x.message); }
    btn.disabled = false;
  });
  document.getElementById("dry").addEventListener("click", async () => {
    const out = document.getElementById("dryout");
    try { const r = await api("/reminders", { method: "POST", body: { dry_run: true } }); out.textContent = r.reminders ? JSON.stringify(r, null, 2) : `Nothing to send today (${r.today}).`; }
    catch (x) { out.textContent = x.message; }
  });
}

load().catch((e) => { root.textContent = "Couldn't reach the server: " + e.message; });
