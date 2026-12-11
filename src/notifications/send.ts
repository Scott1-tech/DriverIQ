import "server-only";
/** Thin senders over Resend + Twilio REST (no SDKs). Return provider id or throw. */
export async function sendEmail(to: string, subject: string, html: string): Promise<string> {
  if (!process.env.RESEND_API_KEY || !process.env.ALERT_FROM_EMAIL) throw new Error("Email not configured");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.ALERT_FROM_EMAIL, to: [to], subject, html }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}`);
  return ((await res.json()) as { id: string }).id;
}
export async function sendSms(to: string, body: string): Promise<string> {
  const sid = process.env.TWILIO_ACCOUNT_SID, token = process.env.TWILIO_AUTH_TOKEN, from = process.env.TWILIO_MESSAGING_SERVICE_SID;
  if (!sid || !token || !from) throw new Error("SMS not configured");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST", headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ To: to, MessagingServiceSid: from, Body: body }),
  });
  if (!res.ok) throw new Error(`Twilio ${res.status}`);
  return ((await res.json()) as { sid: string }).sid;
}
