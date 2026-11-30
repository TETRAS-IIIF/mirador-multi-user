import { EmailServerService } from './email.service';
import { ErrorNotificationThrottle } from '../ErrorFilters/error-notification.utils';

describe('EmailServerService.sendInternalServerErrorNotification', () => {
  const originalEnv = { ...process.env };
  let mailer: { sendMail: jest.Mock };
  let service: EmailServerService;

  const details = (overrides: Record<string, unknown> = {}) => ({
    message: 'boom',
    url: '/auth/reset-password',
    method: 'POST',
    timestamp: '2026-01-01T00:00:00.000Z',
    body: { password: 'hunter2', token: 'reset-token', title: '<b>x</b>' },
    user: { id: 0, email: 'unknown', name: 'unknown' },
    stack: 'Error: boom\n    at <anonymous>',
    ...overrides,
  });

  beforeEach(() => {
    process.env.SMTP_DOMAIN = 'smtp.example.test';
    process.env.ADMIN_MAIL = 'admin@example.test';
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mailer = { sendMail: jest.fn().mockResolvedValue(undefined) };
    service = new EmailServerService(mailer as any, {} as any);
    (service as any).errorMailThrottle = new ErrorNotificationThrottle({
      dedupWindowMs: 15 * 60 * 1000,
      maxPerHour: 3,
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('never mails credentials, and escapes markup', async () => {
    await service.sendInternalServerErrorNotification(details());

    expect(mailer.sendMail).toHaveBeenCalledTimes(1);
    const mail = mailer.sendMail.mock.calls[0][0];
    expect(mail.html).not.toMatch(/hunter2|reset-token/);
    expect(mail.html).toContain('[REDACTED]');
    expect(mail.html).not.toContain('<b>x</b>');
    expect(mail.html).toContain('&lt;anonymous&gt;');
  });

  it('mails a repeated error once, and stops at the hourly cap', async () => {
    for (let i = 0; i < 20; i++) {
      await service.sendInternalServerErrorNotification(details());
    }
    expect(mailer.sendMail).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 20; i++) {
      await service.sendInternalServerErrorNotification(
        details({ url: `/route-${String.fromCharCode(97 + i)}` }),
      );
    }
    expect(mailer.sendMail).toHaveBeenCalledTimes(3);
  });

  it('does nothing without SMTP', async () => {
    delete process.env.SMTP_DOMAIN;
    await service.sendInternalServerErrorNotification(details());
    expect(mailer.sendMail).not.toHaveBeenCalled();
  });
});
