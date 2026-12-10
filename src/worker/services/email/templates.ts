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
