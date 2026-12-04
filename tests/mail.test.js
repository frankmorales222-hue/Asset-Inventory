import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { sendMail, mailProvider, mailProblem, resetMail } from "../server/mail.js";
import { openDb, makeStore } from "../server/db.js";
import { makeAuth } from "../server/auth.js";
import { createServer } from "../server/app.js";

// A stand-in for Microsoft's sign-in (login.microsoftonline.com) and Graph (graph.microsoft.com).
const fake = { tokens: 0, sends: [], tokenReplies: [], sendReplies: [] };
let srv;
before(async () => {
  srv = http.createServer(async (req, res) => {
    let raw = ""; for await (const c of req) raw += c;
    const reply = (status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)); };
    const t = req.url.match(/^\/([^/]+)\/oauth2\/v2\.0\/token$/);
    if (t && req.method === "POST") {
      fake.tokens++;
      const form = Object.fromEntries(new URLSearchParams(raw));
      fake.lastToken = { tenant: decodeURIComponent(t[1]), ...form };
      const r = fake.tokenReplies.shift();
      if (r) return reply(r.status, r.body);
      return reply(200, { access_token: `tok${fake.tokens}`, expires_in: 3599, token_type: "Bearer" });
    }
    const s = req.url.match(/^\/v1\.0\/users\/([^/]+)\/sendMail$/);
    if (s && req.method === "POST") {
      fake.sends.push({ sender: decodeURIComponent(s[1]), auth: req.headers.authorization, body: JSON.parse(raw) });
      const r = fake.sendReplies.shift();
      if (r) return reply(r.status, r.body);
      return reply(202);
    }
    reply(404, { error: { message: "unexpected " + req.url } });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  process.env.GRAPH_LOGIN_URL = base; process.env.GRAPH_API_URL = base;
});
after(() => srv.close());
beforeEach(() => {
  Object.assign(fake, { tokens: 0, sends: [], tokenReplies: [], sendReplies: [] });
  for (const k of ["MAIL_PROVIDER", "SMTP_HOST", "GRAPH_TENANT_ID", "GRAPH_CLIENT_ID", "GRAPH_CLIENT_SECRET", "GRAPH_SENDER"]) delete process.env[k];
  resetMail();
});
const useGraph = () => Object.assign(process.env, { MAIL_PROVIDER: "graph", GRAPH_TENANT_ID: "contoso-tenant", GRAPH_CLIENT_ID: "app-id", GRAPH_CLIENT_SECRET: "s3cret", GRAPH_SENDER: "it-alerts@contoso.com" });

test("picks the provider from .env and says what is missing", () => {
  assert.equal(mailProvider(), ""); assert.match(mailProblem(), /isn't set up/);
  process.env.SMTP_HOST = "smtp.example.com"; assert.equal(mailProvider(), "smtp"); assert.equal(mailProblem(), "");
  process.env.GRAPH_TENANT_ID = "t"; assert.equal(mailProvider(), "graph", "Graph settings win when both are present");
  assert.match(mailProblem(), /needs GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET, GRAPH_SENDER/);
  process.env.MAIL_PROVIDER = "smtp"; assert.equal(mailProvider(), "smtp");
  process.env.MAIL_PROVIDER = "outlook"; assert.equal(mailProvider(), ""); assert.match(mailProblem(), /isn't recognized/);
});

test("sends through Graph as the app, reusing one sign-in", async () => {
  useGraph();
  await sendMail({ to: "pat@contoso.com; sam@contoso.com", subject: "Reminder", body: "<p>Arriving <b>tomorrow</b></p>", from_name: "Asset Inventory" });
  await sendMail({ to: "pat@contoso.com", subject: "Low stock", body: "Laptops: 2 in stock" });
  assert.equal(fake.tokens, 1, "the sign-in is cached");
  assert.deepEqual(fake.lastToken, { tenant: "contoso-tenant", grant_type: "client_credentials", client_id: "app-id", client_secret: "s3cret", scope: "https://graph.microsoft.com/.default" });
  const [a, b] = fake.sends;
  assert.equal(a.sender, "it-alerts@contoso.com"); assert.equal(a.auth, "Bearer tok1");
  assert.deepEqual(a.body.message.toRecipients.map((r) => r.emailAddress.address), ["pat@contoso.com", "sam@contoso.com"]);
  assert.equal(a.body.message.body.contentType, "HTML");
  assert.deepEqual(a.body.message.from, { emailAddress: { address: "it-alerts@contoso.com", name: "Asset Inventory" } });
  assert.equal(a.body.saveToSentItems, false);
  assert.equal(b.body.message.body.contentType, "Text"); assert.equal(b.body.message.from, undefined);
});

test("signs in again once when Graph rejects an expired token", async () => {
  useGraph();
  fake.sendReplies.push({ status: 401, body: { error: { message: "token expired" } } });
  await sendMail({ to: "pat@contoso.com", subject: "x", body: "y" });
  assert.equal(fake.tokens, 2); assert.equal(fake.sends.length, 2); assert.equal(fake.sends[1].auth, "Bearer tok2");
});

test("explains common Microsoft 365 setup mistakes", async () => {
  useGraph();
  fake.tokenReplies.push({ status: 401, body: { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided.\r\nTrace ID: x" } });
  await assert.rejects(sendMail({ to: "pat@contoso.com", subject: "x", body: "y" }), /AADSTS7000215: Invalid client secret provided\. Check GRAPH_CLIENT_SECRET/);
  fake.sendReplies.push({ status: 403, body: { error: { code: "ErrorAccessDenied", message: "Access is denied." } } });
  await assert.rejects(sendMail({ to: "pat@contoso.com", subject: "x", body: "y" }), /didn't send the email \(403\): Access is denied\. Give the app the Mail\.Send/);
  fake.sendReplies.push({ status: 404, body: { error: { message: "The requested user 'it-alerts@contoso.com' is invalid." } } });
  await assert.rejects(sendMail({ to: "pat@contoso.com", subject: "x", body: "y" }), /Check GRAPH_SENDER/);
  delete process.env.GRAPH_SENDER;
  await assert.rejects(sendMail({ to: "pat@contoso.com", subject: "x", body: "y" }), (e) => e.status === 503 && /needs GRAPH_SENDER/.test(e.message));
});

test("Settings › Send test email: admins only, to their own address", async () => {
  const db = openDb(":memory:"), store = makeStore(db), auth = makeAuth(db);
  auth.createUser({ email: "admin@contoso.com", password: "password1", role: "admin" });
  auth.createUser({ email: "tech@contoso.com", password: "password1", role: "user" });
  const server = createServer({ store, auth });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const as = async (email) => {
    const r = await fetch(base + "/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password: "password1" }) });
    const cookie = r.headers.get("set-cookie").split(";")[0];
    return (path, body) => fetch(base + path, { method: body === undefined ? "GET" : "POST", headers: { "Content-Type": "application/json", cookie }, body: JSON.stringify(body) }).then(async (x) => ({ status: x.status, data: await x.json() }));
  };
  try {
    const admin = await as("admin@contoso.com"), tech = await as("tech@contoso.com");
    let r = await admin("/email/test", {});
    assert.equal(r.status, 503); assert.match(r.data.error, /isn't set up/);
    useGraph();
    assert.equal((await tech("/email/test", {})).status, 403);
    r = await admin("/email/test", { to: "someone-else@example.com" });
    assert.equal(r.status, 200); assert.equal(r.data.to, "admin@contoso.com"); assert.equal(r.data.provider, "graph");
    assert.deepEqual(fake.sends.at(-1).body.message.toRecipients, [{ emailAddress: { address: "admin@contoso.com" } }]);
    assert.match(fake.sends.at(-1).body.message.body.content, /Microsoft 365 \(from it-alerts@contoso\.com\)/);
    assert.equal((await admin("/email", { to: "x@example.com", subject: "spam" })).status, 404, "no open send endpoint");
    assert.equal((await admin("/status")).data.email_provider, "graph");
  } finally { await new Promise((r) => server.close(r)); db.close(); }
});
