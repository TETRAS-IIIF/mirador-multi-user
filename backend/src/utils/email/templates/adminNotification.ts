import { escapeHtml } from '../../escape-html';

/** What happened to the account, for the admin's "business alert" mails. */
export type AdminUserEvent = 'created' | 'login' | 'oidcLogin' | 'deleted';

const WORDING: Record<AdminUserEvent, { subject: string; sentence: string }> = {
  created: { subject: 'New user created', sentence: 'A new user signed up' },
  login: { subject: 'User logged in', sentence: 'A user logged in' },
  oidcLogin: {
    subject: 'User logged in with OIDC',
    sentence: 'A user logged in with the OIDC provider',
  },
  deleted: { subject: 'User deleted', sentence: 'A user was deleted' },
};

/**
 * Subject, plain text and HTML of the mail sent to ADMIN_MAIL when the
 * BUSINESS_ALERT_ACTIVATED setting is on. Name and email are escaped in the
 * HTML: they are typed by the user.
 */
export function adminUserNotification(
  event: AdminUserEvent,
  user: { id: number; name: string; mail: string },
  date: Date = new Date(),
): { subject: string; text: string; body: string } {
  const when = date.toLocaleString();
  const { subject, sentence } = WORDING[event];
  return {
    subject: `${subject} at ${when}`,
    text: `${sentence}: ${user.name} (${user.mail}), user ID ${user.id}, at ${when}.`,
    body: `
      <p>${escapeHtml(sentence)}.</p>
      <ul>
        <li><strong>Name:</strong> ${escapeHtml(user.name)}</li>
        <li><strong>Email:</strong> ${escapeHtml(user.mail)}</li>
        <li><strong>User ID:</strong> ${escapeHtml(user.id)}</li>
        <li><strong>Date:</strong> ${escapeHtml(when)}</li>
      </ul>
    `,
  };
}
