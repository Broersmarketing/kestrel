/**
 * Sending email for the account service. Kestrel sends two kinds of message, both to the address
 * of an account: the link that confirms the address after signing up, and the link to choose a
 * new password when someone asks for it.
 *
 * A mailer is `{ send({ to, subject, text, html }) }`, resolving when the provider has accepted
 * the message and rejecting with a MailError otherwise.
 *   - resendMailer: Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email),
 *     without a client library.
 *   - memoryMailer: keeps the messages in a list, for the dev server and the tests.
 */

/** The provider refused the message or could not be reached. */
export class MailError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MailError';
  }
}

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const TIMEOUT_MS = 8000;

/**
 * Sends through Resend. `from` is the sender, e.g. 'Kestrel <no-reply@example.com>': its domain
 * must be verified at Resend, or Resend delivers only to the address of its own account holder.
 */
export function resendMailer({ apiKey, from, fetchImpl = fetch }) {
  return {
    async send({ to, subject, text, html }) {
      let response;
      try {
        response = await fetchImpl(RESEND_ENDPOINT, {
          method: 'POST',
          headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ from, to: [to], subject, text, html }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new MailError('The email service could not be reached.');
      }
      if (!response.ok) throw new MailError(`The email service answered ${response.status}.`);
    },
  };
}

/** Keeps every message in `sent` (newest last) and tells `onSend` about it. */
export function memoryMailer({ onSend } = {}) {
  const sent = [];
  return {
    sent,
    async send(message) {
      sent.push(message);
      onSend?.(message);
    },
  };
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

/**
 * One message: a few paragraphs around a link. `before` comes above the link, `after` below it.
 * The plain text and the HTML say the same.
 */
function linkMessage({ to, subject, before, link, action, after, site }) {
  const text = ['Hello,', '', before, '', link, '', after, '', `Kestrel, ${site}`].join('\n');
  const href = escapeHtml(link);
  const html = [
    '<div style="font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Helvetica, Arial, sans-serif; font-size: 16px; line-height: 1.5; color: #16181d; max-width: 480px;">',
    '<p>Hello,</p>',
    `<p>${escapeHtml(before)}</p>`,
    `<p><a href="${href}" style="display: inline-block; padding: 10px 16px; border-radius: 8px; background: #16181d; color: #ffffff; text-decoration: none; font-weight: 600;">${escapeHtml(action)}</a></p>`,
    `<p style="font-size: 13px; color: #5b6170; word-break: break-all;">Or copy this address into your browser:<br>${href}</p>`,
    `<p>${escapeHtml(after)}</p>`,
    `<p style="font-size: 13px; color: #5b6170;">Kestrel, ${escapeHtml(site)}</p>`,
    '</div>',
  ].join('\n');
  return { to, subject, text, html };
}

/**
 * The message with the link to choose a new password. It carries nothing the account holder
 * typed (no name): someone who signs up with another person's address must not get their own
 * words delivered to that person under Kestrel's name. The same goes for verifyMessage.
 */
export function resetMessage({ to, link, site, minutes }) {
  return linkMessage({
    to,
    subject: 'Reset your Kestrel password',
    before: `Someone asked to reset the password of the Kestrel account with this email address. To choose a new password, open this link within ${minutes} minutes:`,
    link,
    action: 'Choose a new password',
    after: 'The link works once. If you did not ask for it, ignore this email: your password stays as it is.',
    site,
  });
}

/** The message with the link that confirms an account's email address. */
export function verifyMessage({ to, link, site, hours }) {
  return linkMessage({
    to,
    subject: 'Confirm your email address for Kestrel',
    before: `A Kestrel account was made with this email address. To confirm that the address is yours, open this link within ${hours} hours:`,
    link,
    action: 'Confirm email address',
    after: 'The link works once. If you did not make this account, ignore this email: the address stays unconfirmed.',
    site,
  });
}
