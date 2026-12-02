// Sign-in and first-run setup screen.
import { api } from "./api.js";
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function showGate(root, { setup }) {
  return new Promise((resolve) => {
    root.innerHTML = `<div class="gate"><form novalidate>
      <img src="/infinx-logo.png" alt="Infinx">
      <h1>${setup ? "Set up Asset Inventory" : "Sign in"}</h1>
      ${setup ? "<p>Create the first admin account. You can add everyone else afterwards under Users.</p>" : ""}
      ${setup ? '<label>Your name<input name="full_name" autocomplete="name" required></label>' : ""}
      <label>Email<input name="email" type="email" autocomplete="username" required></label>
      <label>Password<input name="password" type="password" autocomplete="${setup ? "new-password" : "current-password"}" minlength="8" required></label>
      ${setup ? '<label>Confirm password<input name="password2" type="password" autocomplete="new-password" required></label>' : ""}
      <div class="err" role="alert"></div>
      <button type="submit">${setup ? "Create admin account" : "Sign in"}</button>
    </form></div>`;
    const f = root.querySelector("form"), err = root.querySelector(".err"), btn = f.querySelector("button");
    f.elements.email.focus();
    f.addEventListener("submit", async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(f));
      if (setup && v.password !== v.password2) { err.textContent = "The passwords don't match."; return; }
      if (setup && String(v.password).length < 8) { err.textContent = "Use at least 8 characters for the password."; return; }
      btn.disabled = true; err.textContent = "";
      try {
        const user = await api(setup ? "/setup" : "/login", { method: "POST", body: { email: v.email, password: v.password, full_name: v.full_name } });
        resolve(user);
      } catch (x) { err.textContent = esc(x.message); btn.disabled = false; }
    });
  });
}
