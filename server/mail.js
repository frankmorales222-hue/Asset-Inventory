// Outgoing email for stock alerts and shipping/recovery reminders. Email is optional: without
// it the app works, it just doesn't send. Two ways to send, chosen in .env:
//
// Microsoft 365 (Microsoft Graph), recommended for Office 365:
//   MAIL_PROVIDER=graph
//   GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET   from the app registration in Entra
//   GRAPH_SENDER   the mailbox the email comes from, e.g. it-alerts@yourcompany.com
// The app signs in as itself (client credentials), so no user password is stored.
//
// SMTP (Gmail, a mail relay, …): SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM.
let transport = null;
let token = null; // { value, expires } for Graph

const env = (k) => (process.env[k] || "").trim();
const graphSettings = () => ({ tenant: env("GRAPH_TENANT_ID"), client: env("GRAPH_CLIENT_ID"), secret: env("GRAPH_CLIENT_SECRET"), sender: env("GRAPH_SENDER") });

export function mailProvider() {
  const p = env("MAIL_PROVIDER").toLowerCase();
  if (p === "graph" || p === "microsoft365" || p === "m365") return "graph";
  if (p === "smtp") return "smtp";
  if (p) return "";
  return env("GRAPH_TENANT_ID") ? "graph" : env("SMTP_HOST") ? "smtp" : "";
}
export const mailEnabled = () => !!mailProvider();

// What is missing from .env, so the startup log and the test button can say so plainly.
export function mailProblem() {
  const p = mailProvider();
  if (!p) return env("MAIL_PROVIDER") ? `MAIL_PROVIDER=${env("MAIL_PROVIDER")} isn't recognized; use graph or smtp` : "Email isn't set up";
  if (p === "graph") {
    const g = graphSettings();
    const missing = [["GRAPH_TENANT_ID", g.tenant], ["GRAPH_CLIENT_ID", g.client], ["GRAPH_CLIENT_SECRET", g.secret], ["GRAPH_SENDER", g.sender]].filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) return `Microsoft 365 email needs ${missing.join(", ")} in .env`;
  }
  if (p === "smtp" && !env("SMTP_HOST")) return "SMTP email needs SMTP_HOST in .env";
  return "";
}

const fail = (message, status = 502) => Object.assign(new Error(message), { status });
const recipients = (to) => [...new Set((Array.isArray(to) ? to : String(to || "").split(/[,;]/)).map((x) => String(x).trim()).filter(Boolean))];
const isHtml = (body) => /<[a-z][\s\S]*>/i.test(body || "");

// Same shape as Base44's SendEmail: body may be plain text or HTML.
export async function sendMail({ to, subject, body, from_name }) {
  const problem = mailProblem();
  if (problem) throw fail(problem, 503);
  const list = recipients(to);
  if (!list.length) throw fail("No recipient", 400);
  return mailProvider() === "graph" ? sendGraph({ to: list, subject, body, from_name }) : sendSmtp({ to: list, subject, body, from_name });
}

// ---------- Microsoft Graph ----------
const loginBase = () => env("GRAPH_LOGIN_URL") || "https://login.microsoftonline.com";
const graphBase = () => env("GRAPH_API_URL") || "https://graph.microsoft.com";

async function graphToken() {
  if (token && token.expires > Date.now()) return token.value;
  const g = graphSettings();
  let res;
  try {
    res = await fetch(`${loginBase()}/${encodeURIComponent(g.tenant)}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: g.client, client_secret: g.secret, scope: "https://graph.microsoft.com/.default" }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) { throw fail(`Couldn't reach Microsoft sign-in: ${e.message}`); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) {
    const code = String(data.error_description || data.error || res.status).split(/\r?\n/)[0];
    const hint = /AADSTS7000215|invalid_client/.test(code) ? " Check GRAPH_CLIENT_SECRET (use the secret's Value, not its ID, and make sure it hasn't expired)."
      : /AADSTS700016|AADSTS90002|AADSTS900023/.test(code) ? " Check GRAPH_TENANT_ID and GRAPH_CLIENT_ID." : "";
    throw fail(`Microsoft sign-in failed: ${code}${hint}`);
  }
  token = { value: data.access_token, expires: Date.now() + Math.max(60, (+data.expires_in || 3600) - 300) * 1000 };
  return token.value;
}

async function sendGraph({ to, subject, body, from_name }, retried = false) {
  const g = graphSettings();
  const message = {
    subject: subject || "",
    body: { contentType: isHtml(body) ? "HTML" : "Text", content: body || "" },
    toRecipients: to.map((address) => ({ emailAddress: { address } })),
    ...(from_name ? { from: { emailAddress: { address: g.sender, name: from_name } } } : {}),
  };
  const access = await graphToken();
  let res;
  try {
    res = await fetch(`${graphBase()}/v1.0/users/${encodeURIComponent(g.sender)}/sendMail`, {
      method: "POST",
      headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message, saveToSentItems: false }),
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) { throw fail(`Couldn't reach Microsoft Graph: ${e.message}`); }
  if (res.ok) return;
  // An expired or revoked sign-in: sign in again once.
  if (res.status === 401 && !retried) { token = null; return sendGraph({ to, subject, body, from_name }, true); }
  const data = await res.json().catch(() => ({}));
  const msg = data?.error?.message || res.statusText || String(res.status);
  const hint = res.status === 403 ? " Give the app the Mail.Send application permission with admin consent, and make sure the mailbox access policy includes GRAPH_SENDER."
    : res.status === 404 ? " Check GRAPH_SENDER: it must be an existing mailbox in your Microsoft 365 tenant." : "";
  throw fail(`Microsoft 365 didn't send the email (${res.status}): ${msg}${hint}`);
}

// ---------- SMTP ----------
async function sendSmtp({ to, subject, body, from_name }) {
  if (!transport) {
    const nodemailer = (await import("nodemailer")).default;
    const port = +(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
    });
  }
  const fromAddr = process.env.SMTP_FROM || process.env.SMTP_USER;
  await transport.sendMail({
    from: from_name ? `"${from_name.replace(/"/g, "")}" <${fromAddr}>` : fromAddr,
    to: to.join(", "),
    subject,
    ...(isHtml(body) ? { html: body } : { text: body }),
  });
}

// For tests: forget the cached Graph sign-in and SMTP connection.
export function resetMail() { token = null; transport = null; }
