import { Inject, Injectable, Optional } from '@nestjs/common';
import { createTransport, SendMailOptions, Transporter } from 'nodemailer';

/** Injection token to replace the SMTP transport (tests only). */
export const MAIL_TRANSPORT = 'MAIL_TRANSPORT';

/**
 * Builds the SMTP transport from the SMTP_* environment variables, with the
 * same options the app has always used. Nothing connects until a mail is
 * sent, so an unset SMTP_DOMAIN only fails at send time; callers check
 * SMTP_DOMAIN themselves to skip sending.
 */
export function createSmtpTransport(env = process.env): Transporter {
  return createTransport(
    {
      host: String(env.SMTP_DOMAIN),
      port: Number(env.SMTP_PORT),
      ignoreTLS: env.SMTP_IGNORE_TLS === 'true',
      secure: env.SMTP_SSL === 'true',
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASSWORD,
      },
      socketTimeout: 10000,
      connectionTimeout: 10000,
      debug: true,
    },
    {
      from: `"${env.NAME_MAIL}" <${env.FROM_MAIL}>`,
    },
  );
}

/** Thin wrapper around a nodemailer transport. */
@Injectable()
export class MailTransportService {
  private readonly transporter: Transporter;

  constructor(@Optional() @Inject(MAIL_TRANSPORT) transporter?: Transporter) {
    this.transporter = transporter ?? createSmtpTransport();
  }

  sendMail(options: SendMailOptions) {
    return this.transporter.sendMail(options);
  }
}
