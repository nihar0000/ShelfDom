/**
 * Email templates (SPEC.md §6.4: every variable is escaped). Plain, accessible
 * HTML with a text alternative. Sign-in emails are transactional.
 */
import type { EmailMessage } from "./sender.ts";

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

export interface MagicLinkEmailInput {
  to: string;
  url: string;
  validMinutes: number;
  mailingAddress: string;
}

export function magicLinkEmail(input: MagicLinkEmailInput): EmailMessage {
  const url = escapeHtml(input.url);
  const address = escapeHtml(input.mailingAddress);
  const subject = "Your Shelfdom sign-in link";
  const html = `<!doctype html>
<html lang="en-CA"><body style="margin:0;padding:24px;background:#f6efdf;font-family:Arial,sans-serif;color:#2a1f16">
<table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#fffbf2;border:1px solid #d9c9a8;padding:24px">
<tr><td>
<h1 style="font-family:Georgia,serif;font-weight:normal;font-size:26px;margin:0 0 16px">Sign in to Shelfdom</h1>
<p style="font-size:16px;line-height:24px;margin:0 0 20px">Tap the button below, then tap <strong>Sign in</strong> on the page that opens. The link works once and expires in ${input.validMinutes} minutes.</p>
<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#7b1e2b;color:#fff8ec;padding:12px 20px;text-decoration:none;font-size:16px">Open Shelfdom</a></p>
<p style="font-size:14px;line-height:20px;color:#5a4836;margin:0 0 8px">If the button doesn't work, copy this address into your browser:</p>
<p style="font-size:14px;line-height:20px;word-break:break-all;margin:0 0 20px"><a href="${url}" style="color:#7b1e2b">${url}</a></p>
<p style="font-size:14px;line-height:20px;color:#5a4836;margin:0">Didn't ask for this? You can ignore this email; nobody can sign in without the link.</p>
</td></tr></table>
<p style="max-width:480px;margin:16px auto 0;font-size:12px;line-height:16px;color:#5a4836">Shelfdom · ${address}</p>
</body></html>`;
  const text = [
    "Sign in to Shelfdom",
    "",
    `Open this link, then tap "Sign in". It works once and expires in ${input.validMinutes} minutes:`,
    input.url,
    "",
    "Didn't ask for this? You can ignore this email; nobody can sign in without the link.",
    "",
    `Shelfdom · ${input.mailingAddress}`,
  ].join("\n");
  return { to: input.to, subject, html, text };
}

/** Shared frame for the M5 emails: heading, body HTML and a footer (§6.11.5). */
function frame(heading: string, bodyHtml: string, footerHtml: string): string {
  return `<!doctype html>
<html lang="en-CA"><body style="margin:0;padding:24px;background:#f6efdf;font-family:Arial,sans-serif;color:#2a1f16">
<table role="presentation" width="100%" style="max-width:480px;margin:0 auto;background:#fffbf2;border:1px solid #d9c9a8;padding:24px">
<tr><td>
<h1 style="font-family:Georgia,serif;font-weight:normal;font-size:26px;margin:0 0 16px">${escapeHtml(heading)}</h1>
${bodyHtml}
</td></tr></table>
<p style="max-width:480px;margin:16px auto 0;font-size:12px;line-height:16px;color:#5a4836">${footerHtml}</p>
</body></html>`;
}

const P = 'style="font-size:16px;line-height:24px;margin:0 0 16px"';
const LINK = 'style="color:#7b1e2b"';

/** Transactional confirmation of `DELETE /me` (§6.11.5, §6.11.6 step 1). */
export function accountDeletedEmail(input: { to: string; mailingAddress: string }): EmailMessage {
  const subject = "Your Shelfdom account was deleted";
  const lines = [
    "Your Shelfdom account has been deleted. Your profile, listings and reviews are no longer visible.",
    "The rest of your personal data is removed within 30 days, and from our backups within a further 30 days.",
    "If you didn't ask for this, reply to this email right away.",
  ];
  const html = frame(
    "Account deleted",
    lines.map((line) => `<p ${P}>${escapeHtml(line)}</p>`).join("\n"),
    `Shelfdom · ${escapeHtml(input.mailingAddress)}`,
  );
  const text = ["Account deleted", "", ...lines, "", `Shelfdom · ${input.mailingAddress}`].join(
    "\n",
  );
  return { to: input.to, subject, html, text };
}

export interface DigestEmailInput {
  to: string;
  unread: number;
  items: readonly { title: string; body: string }[];
  appUrl: string;
  settingsUrl: string;
  unsubscribeUrl: string;
  mailingAddress: string;
}

/** The opt-in daily digest (FR-NOTIF-04) with the CASL footer and RFC 8058 one-click unsubscribe. */
export function digestEmail(input: DigestEmailInput): EmailMessage {
  const subject =
    input.unread === 1
      ? "You have 1 unread notification on Shelfdom"
      : `You have ${input.unread} unread notifications on Shelfdom`;
  const list = input.items
    .map(
      (item) =>
        `<li style="margin:0 0 12px"><strong>${escapeHtml(item.title)}</strong><br>${escapeHtml(item.body)}</li>`,
    )
    .join("\n");
  const body = `<p ${P}>Here's what happened while you were away.</p>
<ul style="font-size:16px;line-height:24px;margin:0 0 20px;padding-left:20px">
${list}
</ul>
<p style="margin:0"><a href="${escapeHtml(input.appUrl)}" style="display:inline-block;background:#7b1e2b;color:#fff8ec;padding:12px 20px;text-decoration:none;font-size:16px">Open Shelfdom</a></p>`;
  const footer = `You get this daily digest because you turned it on. <a href="${escapeHtml(input.unsubscribeUrl)}" ${LINK}>Unsubscribe</a> · <a href="${escapeHtml(input.settingsUrl)}" ${LINK}>Notification settings</a><br>Shelfdom · ${escapeHtml(input.mailingAddress)}`;
  const text = [
    subject,
    "",
    ...input.items.flatMap((item) => [item.title, item.body, ""]),
    `Open Shelfdom: ${input.appUrl}`,
    "",
    "You get this daily digest because you turned it on.",
    `Unsubscribe: ${input.unsubscribeUrl}`,
    `Notification settings: ${input.settingsUrl}`,
    `Shelfdom · ${input.mailingAddress}`,
  ].join("\n");
  return {
    to: input.to,
    subject,
    html: frame("Your Shelfdom digest", body, footer),
    text,
    headers: {
      "List-Unsubscribe": `<${input.unsubscribeUrl}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}
