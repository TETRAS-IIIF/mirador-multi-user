import { AdminUserEvent, adminUserNotification } from './adminNotification';

describe('adminUserNotification', () => {
  const user = { id: 7, name: 'Alice', mail: 'alice@example.org' };
  const date = new Date('2026-12-14T10:00:00Z');
  const when = date.toLocaleString();

  it.each<[AdminUserEvent, string, string]>([
    ['created', 'New user created', 'A new user signed up'],
    ['login', 'User logged in', 'A user logged in'],
    [
      'oidcLogin',
      'User logged in with OIDC',
      'A user logged in with the OIDC provider',
    ],
    ['deleted', 'User deleted', 'A user was deleted'],
  ])('describes the %s event', (event, subject, sentence) => {
    const mail = adminUserNotification(event, user, date);

    expect(mail.subject).toBe(`${subject} at ${when}`);
    expect(mail.body).toContain(`<p>${sentence}.</p>`);
    expect(mail.text).toBe(
      `${sentence}: Alice (alice@example.org), user ID 7, at ${when}.`,
    );
    // Only the sign-up notification may say that a user was created.
    expect(mail.body.includes('signed up')).toBe(event === 'created');
    expect(mail.body).not.toContain('has been created');
  });

  it('escapes the name and email typed by the user', () => {
    const mail = adminUserNotification(
      'created',
      { id: 1, name: '<img src=x onerror=alert(1)>', mail: 'a"b@example.org' },
      date,
    );

    expect(mail.body).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(mail.body).not.toContain('<img');
    expect(mail.body).toContain('a&quot;b@example.org');
  });
});
