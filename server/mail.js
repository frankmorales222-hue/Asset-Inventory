// Outgoing email through your own SMTP server (Office 365, Gmail, a relay…).
// Email is optional: without SMTP_HOST the app works, it just doesn't send.
let transport = null;

export const mailEnabled = () => !!process.env.SMTP_HOST;

async function getTransport() {
  if (transport) return transport;
  const nodemailer = (await import("nodemailer")).default;
  const port = +(process.env.SMTP_PORT || 587);
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
  });
  return transport;
}

// Same shape as Base44's SendEmail: body may be plain text or HTML.
export async function sendMail({ to, subject, body, from_name }) {
  if (!mailEnabled()) throw Object.assign(new Error("Email is not set up (SMTP_HOST is empty)"), { status: 503 });
  const t = await getTransport();
  const fromAddr = process.env.SMTP_FROM || process.env.SMTP_USER;
  const isHtml = /<[a-z][\s\S]*>/i.test(body || "");
  await t.sendMail({
    from: from_name ? `"${from_name.replace(/"/g, "")}" <${fromAddr}>` : fromAddr,
    to,
    subject,
    ...(isHtml ? { html: body } : { text: body }),
  });
}
