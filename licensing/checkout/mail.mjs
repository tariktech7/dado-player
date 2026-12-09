const ADDRESS = /^[\p{L}\p{N}!#$%&'*+\-/=?^_`{|}~.]+@[a-z\d.-]+$/iu;
const GMAIL_FROM = "dado7player@gmail.com";

export function mailReady(env, from) {
  if (env.DADO_MAIL_PROVIDER === "gmail") {
    return Boolean(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN && from === GMAIL_FROM);
  }
  return Boolean(env.RESEND_API_KEY && from);
}

function base64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

async function sendGmail(env, { from, to, subject, text }, reference) {
  if (!ADDRESS.test(to) || /[^\x21-\x7e]/.test(to)) throw Error("Invalid email recipient.");
  const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: env.GMAIL_CLIENT_ID, client_secret: env.GMAIL_CLIENT_SECRET,
      refresh_token: env.GMAIL_REFRESH_TOKEN, grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(5000),
  });
  if (!tokenResponse.ok) throw Error("Gmail authorization failed.");
  const { access_token: token } = await tokenResponse.json();
  if (typeof token !== "string" || !token) throw Error("Missing Gmail access token.");
  const lines = [
    `From: Dado Player <${from}>`,
    `To: <${to}>`,
    `Subject: =?UTF-8?B?${base64(subject)}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];
  if (reference) lines.push(`Message-ID: <${reference.replace("/", ".")}@dadopay.pages.dev>`);
  const body = base64(text).match(/.{1,76}/g)?.join("\r\n") || "";
  const raw = base64([...lines, "", body, ""].join("\r\n"))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw }),
    signal: AbortSignal.timeout(8000),
  });
}

export async function sendMail(env, { from, to, subject, text, replyTo }, reference) {
  if (!mailReady(env, from)) throw Error("Mail provider is not configured.");
  const response = env.DADO_MAIL_PROVIDER === "gmail"
    ? await sendGmail(env, { from, to, subject, text }, reference)
    : await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json",
        ...(reference ? { "Idempotency-Key": reference } : {}),
      },
      body: JSON.stringify({ from, to: [to], subject, text, reply_to: replyTo }),
      signal: AbortSignal.timeout(8000),
    });
  if (!response.ok) throw Error("Mail provider rejected the message.");
  const { id } = await response.json();
  if (typeof id !== "string" || !id) throw Error("Missing mail delivery reference.");
  return id;
}
