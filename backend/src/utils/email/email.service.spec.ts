import { Test } from '@nestjs/testing';
import { InternalServerErrorException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createTransport, Transporter } from 'nodemailer';
import { EmailServerService } from './email.service';
import {
  createSmtpTransport,
  MAIL_TRANSPORT,
  MailTransportService,
} from './mail-transport.service';
import { Language } from './utils';
import { ErrorNotificationThrottle } from '../ErrorFilters/error-notification.utils';

type SentMail = {
  from: { address: string; name: string };
  to: { address: string }[];
  subject: string;
  text: string;
  html: string;
};

describe('EmailServerService (nodemailer JSON transport)', () => {
  const ENV_KEYS = [
    'SMTP_DOMAIN',
    'INSTANCE_NAME',
    'ADMIN_MAIL',
    'FRONTEND_URL',
    'NAME_MAIL',
    'FROM_MAIL',
    'JWT_EMAIL_VERIFICATION_TOKEN_SECRET',
  ];
  const savedEnv: Record<string, string | undefined> = {};

  let service: EmailServerService;
  let transport: Transporter;
  let sent: SentMail[];

  beforeAll(() => {
    for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  });

  afterAll(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });

  beforeEach(async () => {
    Object.assign(process.env, {
      SMTP_DOMAIN: 'smtp.example.org',
      INSTANCE_NAME: 'MMU Test',
      ADMIN_MAIL: 'admin@example.org',
      FRONTEND_URL: 'https://mmu.example.org',
      JWT_EMAIL_VERIFICATION_TOKEN_SECRET: 'test-secret',
    });
    sent = [];
    transport = createTransport(
      { jsonTransport: true },
      { from: '"MMU" <noreply@example.org>' },
    );
    const realSend = transport.sendMail.bind(transport);
    jest.spyOn(transport, 'sendMail').mockImplementation(async (options) => {
      const info = await realSend(options);
      sent.push(JSON.parse(info.message as unknown as string));
      return info;
    });

    const moduleRef = await Test.createTestingModule({
      providers: [
        EmailServerService,
        MailTransportService,
        JwtService,
        { provide: MAIL_TRANSPORT, useValue: transport },
      ],
    }).compile();
    service = moduleRef.get(EmailServerService);
  });

  it('sends the admin test mail with the instance prefix and default sender', async () => {
    await service.sendTestMail();

    expect(sent).toHaveLength(1);
    expect(sent[0].from).toEqual({
      address: 'noreply@example.org',
      name: 'MMU',
    });
    expect(sent[0].to).toEqual([
      expect.objectContaining({ address: 'admin@example.org' }),
    ]);
    expect(sent[0].subject).toBe('[MMU Test] Test Mail');
    expect(sent[0].html).toContain('<h2>📬 Test Email</h2>');
    expect(sent[0].text).toContain('your mail service is working properly');
  });

  it.each([
    [
      Language.ENGLISH,
      'signUp',
      'Confirm your account',
      'Welcome to MMU Test!',
    ],
    [
      Language.FRENCH,
      'signUp',
      'Confirmez votre compte',
      'Bienvenue sur MMU Test !',
    ],
    [
      Language.ENGLISH,
      'emailChange',
      'Confirm your new email address',
      'The email address of your MMU Test account was changed',
    ],
    [
      Language.FRENCH,
      'emailChange',
      'Confirmez votre nouvelle adresse e-mail',
      'L&#39;adresse e-mail de votre compte MMU Test a été changée',
    ],
  ] as const)(
    'renders the %s %s confirmation mail with its subject, name and link',
    async (language, purpose, subject, expected) => {
      const url = await service.sendConfirmationEmail({
        to: 'alice@example.org',
        purpose,
        userName: 'Alice',
        language,
      });

      expect(url).toMatch(
        /^https:\/\/mmu\.example\.org\/token\/[\w-]+\.[\w-]+\.[\w-]+$/,
      );
      expect(sent).toHaveLength(1);
      expect(sent[0].subject).toBe(`[MMU Test] ${subject}`);
      expect(sent[0].to[0].address).toBe('alice@example.org');
      expect(sent[0].html).toContain(expected);
      expect(sent[0].html).toContain('Alice');
      expect(sent[0].html).toContain(`href="${url}"`);
      expect(sent[0].html).toContain(`lang="${language}"`);
      expect(sent[0].html).toContain('35 minutes');
      expect(sent[0].text).toContain(url);
      expect(sent[0].text).toContain('35 minutes');
      expect(sent[0].text).not.toContain('<');
      // Only the sign-up mail welcomes the user and mentions the terms.
      expect(/Welcome|Bienvenue/.test(sent[0].html)).toBe(purpose === 'signUp');
    },
  );

  it('escapes the user name in the confirmation mail', async () => {
    await service.sendConfirmationEmail({
      to: 'alice@example.org',
      purpose: 'signUp',
      userName: '<b>Eve</b>',
      language: Language.ENGLISH,
    });

    expect(sent[0].html).toContain('&lt;b&gt;Eve&lt;/b&gt;');
    expect(sent[0].html).not.toContain('<b>Eve</b>');
    expect(sent[0].text).toContain('Hello <b>Eve</b>,');
  });

  it('falls back to English for an unknown language', async () => {
    await service.sendConfirmationEmail({
      to: 'alice@example.org',
      purpose: 'signUp',
      userName: 'Alice',
      language: 'de',
    });

    expect(sent[0].subject).toBe('[MMU Test] Confirm your account');
    expect(sent[0].html).toContain('lang="en"');
  });

  it('sends no confirmation mail when SMTP is not configured', async () => {
    process.env.SMTP_DOMAIN = '';

    await expect(
      service.sendConfirmationEmail({
        to: 'alice@example.org',
        purpose: 'signUp',
        userName: 'Alice',
        language: Language.ENGLISH,
      }),
    ).resolves.toBeUndefined();
    expect(sent).toHaveLength(0);
  });

  it.each([
    [Language.ENGLISH, 'Reset your password', 'Hello Bob,'],
    [Language.FRENCH, 'Réinitialisation de votre mot de passe', 'Bonjour Bob,'],
  ])(
    'renders the %s reset password mail with the link',
    async (language, subject, greeting) => {
      await service.sendResetPasswordLink({
        to: 'bob@example.org',
        userName: 'Bob',
        token: 'reset-token',
        language,
      });

      const url = 'https://mmu.example.org/reset-password/reset-token';
      expect(sent).toHaveLength(1);
      expect(sent[0].subject).toBe(`[MMU Test] ${subject}`);
      expect(sent[0].to[0].address).toBe('bob@example.org');
      expect(sent[0].html).toContain(greeting);
      expect(sent[0].html).toContain(url);
      expect(sent[0].html).toContain('15 minutes');
      expect(sent[0].text.startsWith(`${greeting}\n`)).toBe(true);
      expect(sent[0].text).toContain(`\n${url}\n`);
      expect(sent[0].text).not.toContain('\\n');
    },
  );

  it('sends the error notification with escaped content and hidden passwords', async () => {
    await service.sendInternalServerErrorNotification({
      message: 'boom',
      url: '/api/x',
      method: 'POST',
      timestamp: '2026-01-01T00:00:00Z',
      body: { password: 'secret', note: '<script>' },
      user: { id: 7, email: 'u@example.org', name: 'U' },
      stack: 'Error: <b>boom</b>',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe('[MMU Test] 🚨 Internal Server Error: /api/x');
    expect(sent[0].to[0].address).toBe('admin@example.org');
    expect(sent[0].html).toContain('[REDACTED]');
    expect(sent[0].html).not.toContain('secret');
    expect(sent[0].html).toContain('&lt;script&gt;');
    expect(sent[0].html).toContain('Error: &lt;b&gt;boom&lt;/b&gt;');
  });

  it('sends no error notification when SMTP is not configured', async () => {
    delete process.env.SMTP_DOMAIN;

    await service.sendInternalServerErrorNotification({
      message: 'boom',
      url: '/api/x',
      method: 'GET',
      timestamp: 'now',
      body: {},
      user: { id: 1, email: 'u@example.org', name: 'U' },
      stack: '',
    });
    expect(sent).toHaveLength(0);
  });

  it('wraps transport failures in an InternalServerErrorException', async () => {
    (transport.sendMail as jest.Mock).mockRejectedValueOnce(
      new Error('connection refused'),
    );

    await expect(
      service.sendMail({
        to: 'x@example.org',
        subject: 's',
        text: 't',
        body: 'b',
      }),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});

describe('createSmtpTransport', () => {
  it('maps the SMTP_* variables to the nodemailer options', () => {
    const transport = createSmtpTransport({
      SMTP_DOMAIN: 'smtp.example.org',
      SMTP_PORT: '465',
      SMTP_SSL: 'true',
      SMTP_IGNORE_TLS: 'false',
      SMTP_USER: 'user',
      SMTP_PASSWORD: 'pass',
      NAME_MAIL: 'MMU',
      FROM_MAIL: 'noreply@example.org',
    });
    const options = (
      transport as unknown as { options: Record<string, unknown> }
    ).options;

    expect(options).toMatchObject({
      host: 'smtp.example.org',
      port: 465,
      secure: true,
      ignoreTLS: false,
      auth: { user: 'user', pass: 'pass' },
      socketTimeout: 10000,
      connectionTimeout: 10000,
    });
    expect(
      (transport as unknown as { _defaults: Record<string, unknown> })
        ._defaults,
    ).toMatchObject({ from: '"MMU" <noreply@example.org>' });
    transport.close();
  });
});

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
