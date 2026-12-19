// Sends the "forgot PIN" email.
// Set ONE of these in Vercel > Settings > Environment Variables:
//   GMAIL_USER + GMAIL_APP_PASSWORD   (a Gmail address and a 16-letter Google "app password")
//   RESEND_API_KEY + MAIL_FROM        (Resend.com; MAIL_FROM must be on a domain you verified there)
import { HttpError } from "./http.js";

export const mailReady = () =>
  !!((process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) || (process.env.RESEND_API_KEY && process.env.MAIL_FROM) || process.env.MAIL_DEV === "log");

export async function sendMail(to, subject, text, html) {
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    const { default: nodemailer } = await import("nodemailer");
    const t = nodemailer.createTransport({
      host: "smtp.gmail.com", port: 465, secure: true,
      auth: { user: process.env.GMAIL_USER, pass: String(process.env.GMAIL_APP_PASSWORD).replace(/\s+/g, "") },
    });
    await t.sendMail({ from: `"Clueless" <${process.env.GMAIL_USER}>`, to, subject, text, html });
    return;
  }
  if (process.env.RESEND_API_KEY && process.env.MAIL_FROM) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: "Bearer " + process.env.RESEND_API_KEY, "content-type": "application/json" },
      body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, text, html }),
    });
    if (!r.ok) throw new HttpError(502, "Couldn't send the email. Try again in a minute");
    return;
  }
  if (process.env.MAIL_DEV === "log") { console.log("[mail]", to, subject, text); return; } // local testing only
  throw new HttpError(503, "Email isn't set up on the server yet");
}

// The "forgot PIN" email in Clueless colours. Built for inboxes: tables and inline styles,
// no images, no links, no web fonts, plus a plain-text copy. That keeps it out of spam.
export function codeEmail(name, code) {
  const n = String(name || "").replace(/[<>&"']/g, "");
  const tiles = [["C", "#FF4B3E"], ["L", "#FFC53D"], ["U", "#FF4B3E"], ["E", "#14A89A"], ["L", "#4D7CFE"], ["E", "#FF4B3E"], ["S", "#FF6FB5"], ["S", "#FFC53D"]]
    .map(([l, c]) => `<td style="padding:0 2px"><div style="width:30px;height:34px;border:2px solid #1b1b1b;border-radius:8px;background:${c};color:${c === "#FFC53D" ? "#1b1b1b" : "#ffffff"};font:900 18px Impact,'Arial Black',Arial,sans-serif;line-height:34px;text-align:center">${l}</div></td>`).join("");
  const subject = `${code} is your Clueless code`;
  const text = `Arre ${n}! Forgot your PIN? Happens to the best of us.\n\nYour Clueless code is ${code}. It works for 10 minutes.\n\nDidn't ask for this? Ignore this email. Your PIN stays the same.\n\nClueless`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${subject}</title></head>
<body style="margin:0;padding:0;background:#FFF6E0">
<div style="display:none;max-height:0;overflow:hidden">Your code is ${code}. It works for 10 minutes.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FFF6E0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px">
<tr><td align="center" style="padding:0 0 18px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${tiles}</tr></table></td></tr>
<tr><td style="background:#ffffff;border:3px solid #1b1b1b;border-radius:20px;padding:26px 22px;font-family:Arial,Helvetica,sans-serif;color:#1b1b1b">
<p style="margin:0 0 6px;font:900 24px Impact,'Arial Black',Arial,sans-serif;letter-spacing:.5px;text-transform:uppercase">Arre ${n}!</p>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5">Forgot your PIN? Happens to the best of us. Type this code in Clueless to set a new one:</p>
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto 8px"><tr><td style="background:#ffffff;border:3px solid #1b1b1b;border-radius:14px;padding:10px 22px;font:900 34px Impact,'Arial Black',Arial,sans-serif;line-height:44px;letter-spacing:8px;color:#1b1b1b;text-align:center;-webkit-user-select:all;user-select:all">${code}</td></tr></table>
<p style="margin:0 0 18px;text-align:center;font-size:13px;color:#6b6b6b">Tap and hold the code to copy it</p>
<p style="margin:0 0 18px;text-align:center"><span style="display:inline-block;background:#FFC53D;border:2px solid #1b1b1b;border-radius:99px;padding:6px 14px;font-size:14px;font-weight:700">&#9203; Works for 10 minutes</span></p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#6b6b6b">Didn't ask for this? Ignore this email. Your PIN stays the same, and nobody can get in without this code.</p>
</td></tr>
<tr><td align="center" style="padding:16px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#8a8170">Clueless &middot; the desi guessing game</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
