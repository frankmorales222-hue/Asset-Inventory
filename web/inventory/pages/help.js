import { GUIDE, OUT_OF_SCOPE, PAGES, RESPONSE_SCHEMA, SUGGESTED, buildPrompt, localAnswer } from "../help.js";
import { esc } from "../shared.js";

// `app` gives access to the inventory state and actions owned by mount() in app.js.
export function makeHelpPage(app) {
  // ---------- Help (chatbot grounded in the app guide) ----------
  const H = { msgs: [{ who: "bot", text: "Hi! I can walk you through anything in Asset Inventory, step by step. Ask a question below or pick a guide on the right." }], busy: false };
  function countsText() {
    const lines = [];
    app.ENT_VIEW.forEach((e) => app.TYPES_VIEW.forEach((t) => { const c = {}; app.assets.forEach((a) => { if (a.entity === e && a.type === t) c[a.status] = (c[a.status] || 0) + 1; }); const parts = Object.entries(c).map(([s, n]) => `${s} ${n}`); if (parts.length) lines.push(`${e} · ${t}: ${parts.join(", ")}`); }));
    return lines.join("\n") || "(no devices loaded yet)";
  }
  const pageName = (k) => (PAGES[k] || k).replace(/ \(.*\)$/, "");
  function botHtml(m) {
    if (m.who === "me") return `<div class="hm me"><div class="hb">${esc(m.text)}</div></div>`;
    return `<div class="hm bot"><div class="hb">${esc(m.text)}${m.steps && m.steps.length ? `<ol class="hsteps">${m.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}${m.tip ? `<div class="htip">${esc(m.tip)}</div>` : ""}${m.page && PAGES[m.page] && m.page !== "help" ? `<button class="btn p hgo" data-goto="${m.page}">Take me there › ${esc(pageName(m.page))}</button>` : ""}${m.chips ? `<div class="hchips">${m.chips.map((c) => `<button class="chip" data-ask="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}</div></div>`;
  }
  function helpView() {
    return `<style>.hgrid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:16px;align-items:start}@media (max-width:1000px){.hgrid{grid-template-columns:minmax(0,1fr)}}
  .chat{display:grid;grid-template-rows:auto auto;gap:12px}.msgs{display:grid;gap:12px;max-height:62vh;overflow:auto;padding:4px 2px}.hm{display:flex}.hm.me{justify-content:flex-end}.hb{max-width:85%;padding:12px 14px;border-radius:12px;background:var(--soft);line-height:1.5;display:grid;gap:8px}.hm.me .hb{background:var(--acc);color:var(--acc-fg)}
  .hsteps{margin:0;padding-left:22px;display:grid;gap:6px;list-style:decimal}.hsteps li{padding-left:4px}.htip{font-size:13px;color:var(--mut);border-left:3px solid var(--acc);padding-left:10px}.hgo{justify-self:start}
  .hchips{display:flex;flex-wrap:wrap;gap:6px}.chip{font:inherit;font-size:13px;border:1px solid var(--line);background:var(--surf);color:var(--fg);border-radius:999px;padding:6px 12px;cursor:pointer;text-align:left}.chip:hover{border-color:var(--acc)}
  .hform{display:flex;gap:8px}.hform input{flex:1;min-width:0;font:inherit;color:var(--fg);background:var(--surf);border:1px solid var(--line);border-radius:var(--rb);padding:10px 14px}
  .glist{display:grid;gap:2px;max-height:62vh;overflow:auto}.glist button{all:unset;cursor:pointer;padding:8px 10px;border-radius:6px}.glist button:hover{background:var(--soft)}.glist button:focus-visible{outline:2px solid var(--acc)}
  .typing{color:var(--mut);font-size:13px}</style>
  <div><h1>Help</h1><div class="sub">Ask how to do anything in Asset Inventory. Answers come only from this app's guide and your live counts.</div></div>
  <div class="hgrid"><section class="card chat"><div class="msgs" id="msgs">${H.msgs.map(botHtml).join("")}${H.busy ? '<div class="typing">Looking that up…</div>' : ""}</div>
   ${H.msgs.length < 2 ? `<div class="hchips">${SUGGESTED.map((c) => `<button class="chip" data-ask="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}
   <form id="hf" class="hform"><input id="hq" placeholder="Ask a question, e.g. How do I return a laptop?" autocomplete="off" aria-label="Ask Help a question" ${H.busy ? "disabled" : ""}><button class="btn p" type="submit" ${H.busy ? "disabled" : ""}>Ask</button></form></section>
   <section class="card"><h2>Guides</h2><div class="glist">${GUIDE.map((t) => `<button data-guide="${t.id}">${esc(t.title)}</button>`).join("")}</div></section></div>`;
  }
  function scrollChat() { const m = app.root.querySelector("#msgs"); if (m) m.scrollTop = m.scrollHeight; }
  function showHelp() { app.render(); scrollChat(); app.root.querySelector("#hq")?.focus(); }
  async function askHelp(q) {
    q = (q || "").trim(); if (!q || H.busy) return;
    const history = H.msgs.slice(-6).map((m) => ({ who: m.who, text: m.text + (m.steps ? " " + m.steps.join(" ") : "") }));
    H.msgs.push({ who: "me", text: q }); H.busy = true; showHelp();
    let r = null;
    if (app.askAI) {
      try {
        const prompt = buildPrompt({ question: q, history, context: { skin: app.S.skin, role: app.isAdmin ? "admin" : "user (not admin)", page: pageName(app.S.lastPage || "overview"), counts: countsText() } });
        const out = await app.askAI(prompt, RESPONSE_SCHEMA);
        if (out && typeof out === "object" && typeof out.answer === "string") r = out;
      } catch (e) { console.error(e); }
    }
    if (!r) r = localAnswer(q);
    if (!r) H.msgs.push({ who: "bot", text: "I couldn't find that in the app guide. Try asking how to do something in the app, or pick one of these:", chips: SUGGESTED.slice(0, 4) });
    else if (!r.in_scope) H.msgs.push({ who: "bot", text: OUT_OF_SCOPE, chips: SUGGESTED.slice(0, 3) });
    else H.msgs.push({ who: "bot", text: r.answer, steps: (r.steps || []).filter(Boolean), page: r.page || "", tip: r.tip || "" });
    H.busy = false; showHelp();
  }
  function showGuide(id) { const t = GUIDE.find((x) => x.id === id); if (!t) return; H.msgs.push({ who: "me", text: t.title }); H.msgs.push({ who: "bot", text: t.title + ":", steps: t.steps, page: t.page, tip: t.notes }); showHelp(); }

  return { H, countsText, pageName, botHtml, helpView, scrollChat, showHelp, askHelp, showGuide };
}
