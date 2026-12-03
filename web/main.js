import "./inventory/inventory.css";
import "./auth.css";
import { mount } from "./inventory/app.js";
import { api, db } from "./api.js";
import { showGate } from "./gate.js";

const root = document.getElementById("root");

async function currentUser() {
  try { return await api("/me"); }
  catch (e) {
    if (e.status !== 401) throw e;
    const st = await api("/status");
    return showGate(root, { setup: st.setup });
  }
}

async function start() {
  const user = await currentUser();
  root.innerHTML = "";
  mount(root, {
    db,
    user,
    loadExcel: async () => (await import("exceljs")).default,
    sendEmail: (to, subject, body) => api("/email", { method: "POST", body: { to, subject, body, from_name: "Asset Inventory" } }),
    savePrefs: (p) => api("/me", { method: "PUT", body: p }),
    checkStockAlerts: () => user.role === "viewer" ? Promise.resolve() : api("/stock-alerts", { method: "POST" }),
  });
  // Account links under "Signed in as".
  const who = document.getElementById("who");
  if (who) {
    const links = document.createElement("span");
    links.className = "acct";
    links.innerHTML = `${user.role === "admin" ? '<a href="/users.html">Users</a>' : ""}<a href="/users.html#me">Password</a><a href="#" data-out>Sign out</a>`;
    links.querySelector("[data-out]").addEventListener("click", async (e) => { e.preventDefault(); await api("/logout", { method: "POST" }).catch(() => {}); location.href = "/"; });
    who.appendChild(links);
  }
}

start().catch((e) => {
  console.error(e);
  root.innerHTML = `<div style="padding:40px;font-family:sans-serif"><h2>Couldn't reach the Asset Inventory server</h2><p>${String(e.message).replace(/</g, "&lt;")}</p><p>Make sure it is running (npm start), then reload this page.</p></div>`;
});
