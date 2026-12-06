import {
  Injectable,
  InternalServerErrorException,
  HttpException,
} from '@nestjs/common';
import { MailService } from './IMailService';
import { CustomLogger } from '../Logger/CustomLogger.service';
import { ConfirmationEmailDto } from './Dto/ConfirmationEmailDto';
import { confirmationEmailTemplateEnglish } from './templates/confirmationMail/English';
import { JwtService } from '@nestjs/jwt';
import { resetPasswordEnglish } from './templates/resetPassword/ResetPasswordEnglish';
import { ResetPasswordEmailDto } from './Dto/resetPasswordEmailDto';
import { confirmationEmailTemplateFrench } from './templates/confirmationMail/French';
import { Language } from './utils';
import { resetPasswordFrench } from './templates/resetPassword/French';
import {
  ErrorNotificationThrottle,
  errorSignature,
  escapeHtml,
  redactSensitive,
  redactString,
  redactUrl,
  sharedErrorNotificationThrottle,
} from '../ErrorFilters/error-notification.utils';
import { MailTransportService } from './mail-transport.service';

const MAX_MAILED_BODY_LENGTH = 20000;

@Injectable()
export class EmailServerService implements MailService {
  private readonly logger = new CustomLogger();
  private errorMailThrottle: ErrorNotificationThrottle =
    sharedErrorNotificationThrottle();

  constructor(
    private readonly mailTransport: MailTransportService,
    private readonly jwtService: JwtService,
  ) {}

  private _confirmMailTemplate(
    url: string,
    name: string,
    language: string,
  ): string {
    switch (language) {
      case Language.ENGLISH:
        return confirmationEmailTemplateEnglish({ url, name });
      case Language.FRENCH:
        return confirmationEmailTemplateFrench({ url, name });
      default:
        throw new Error(`Unsupported language: ${language}`);
    }
  }

  private _passwordResetTemplate(
    url: string,
    name: string,
    language: Language,
  ): string {
    switch (language) {
      case Language.ENGLISH:
        return resetPasswordEnglish({ url, name });
      case Language.FRENCH:
        return resetPasswordFrench({ url, name });
      default:
        throw new Error(`Unsupported language: ${language}`);
    }
  }

  async sendTestMail() {
    try {
      const subject = 'Test Mail';
      const mailBody = `
      <h2>📬 Test Email</h2>
      <p>This is a test email sent from your NestJS backend.</p>
      <p>If you're seeing this, then your mail service is working properly ✅</p>
      <hr />
      <p style="font-size: 12px; color: gray;">This is an automated message. No action is required.</p>
    `;

      const textBody = `
Test Email

This is a test email sent from your NestJS backend.

If you're seeing this, then your mail service is working properly ✅

(This is an automated message. No action is required.)
    `;
      await this.sendMail({
        to: process.env.ADMIN_MAIL,
        subject: subject,
        body: mailBody,
        text: textBody,
      });
    } catch (error) {
      this.logger.error('An error occured', error);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException(error.message);
    }
  }

  //UNCOMMENT FOR TESTS
  async sendMailSandBox() // email: CreateEmailServerDto
  : Promise<void> {
    //   // Generate the template directly using the data
    //   const renderedTemplate = this._bodyTemplate();
    //
    //   // Send the email with the rendered HTML
    //   await this._processSendEmail(
    //     email.to,
    //     email.subject,
    //     email.text,
    //     renderedTemplate,
    //   );
    // }
    //
    // /**
    //  * Generate the HTML email body from the given data using a template.
    //  *
    //  * @param {Object} data - The data object to be passed to the template.
    //  * @return {string} The rendered HTML template.
    //  */
    // _bodyTemplate(): string {
    //   // Use the template function to generate the HTML content
    //   return accountCreationTemplate({
    //     userName: 'Antoine',
    //   });
  }
  async sendInternalServerErrorNotification(details: {
    message: string;
    url: string;
    method: string;
    timestamp: string;
    body: unknown;
    user: {
      id: number;
      email: string;
      name: string;
    };
    stack: string;
  }) {
    if (!process.env.SMTP_DOMAIN) {
      return;
    }

    // Unauthenticated requests can trigger errors at will: without a limit,
    // they would flood the admin mailbox.
    const decision = this.errorMailThrottle.check(
      errorSignature(details.method, details.url, details.message),
    );
    if (decision.send === false) {
      console.warn('Internal server error notification skipped (rate limit)');
      return;
    }
    const suppressedSinceLast = decision.suppressedSinceLast;

    try {
      console.log('Send mail internal server error');

      // Callers already redact; done again here so that no caller can mail
      // a password, a token or an Authorization header by mistake.
      const url = redactUrl(details.url);
      const subject = `🚨 Internal Server Error: ${url}`.replace(
        /[\r\n]/g,
        ' ',
      );

      let serializedBody =
        JSON.stringify(
          redactSensitive(details.body ?? 'No body content'),
          null,
          2,
        ) ?? 'No body content';
      if (serializedBody.length > MAX_MAILED_BODY_LENGTH) {
        serializedBody = `${serializedBody.slice(0, MAX_MAILED_BODY_LENGTH)}\n… [truncated]`;
      }

      const stackTrace = redactString(details.stack || '');
      const formattedStack = stackTrace.trim()
        ? `<pre style="background: #fee; padding: 10px; border-radius: 5px; white-space: pre-wrap; color: darkred;">${escapeHtml(stackTrace)}</pre>`
        : '<p>No stack trace available</p>';

      const suppressed = suppressedSinceLast
        ? `<p><strong>Similar errors not mailed since the previous notification:</strong> ${suppressedSinceLast}</p>`
        : '';

      const mailBody = `
    <h2 style="color: red;">🚨 Internal Server Error</h2>
    <p><strong>Host:</strong> ${escapeHtml(process.env.HOST || 'N/A')}</p>
    <p><strong>URL:</strong> ${escapeHtml(url)}</p>
    <p><strong>Method:</strong> ${escapeHtml(details.method)}</p>
    <p><strong>Message:</strong> ${escapeHtml(redactString(details.message || 'No error message'))}</p>
    ${suppressed}
    <h3>User Details</h3>
    <p><strong>ID:</strong> ${escapeHtml(details.user?.id || 'N/A')}</p>
    <p><strong>Email:</strong> ${escapeHtml(details.user?.email || 'N/A')}</p>
    <p><strong>Name:</strong> ${escapeHtml(details.user?.name || 'N/A')}</p>
    <h3>Request Body (sensitive fields redacted)</h3>
    <pre style="background: #f4f4f4; padding: 10px; border-radius: 5px; white-space: pre-wrap;">${escapeHtml(serializedBody)}</pre>
    <p><strong>Timestamp:</strong> ${escapeHtml(details.timestamp)}</p>
    <h3>Stack Trace</h3>
    ${formattedStack}
  `;

      await this.sendMail({
        to: process.env.ADMIN_MAIL,
        subject: subject,
        body: mailBody,
        text: mailBody,
      });
    } catch (error) {
      console.error(
        'Failed to send internal server error notification:',
        error,
      );
      console.error('Retry to send error mail ...');

      // Try to send the simplest error mail
      try {
        await this.sendMail({
          to: process.env.ADMIN_MAIL,
          subject: 'Error occurred on ' + process.env.INSTANCE_NAME,
          body: 'An error occurred while sending classic error mail, check the logs for more details',
          text: 'An error occurred while sending classic error mail, check the logs for more details',
        });
      } catch (error) {
        console.error('Failed to send second error email', error);
      }

      console.error('Error mail sent, check the logs for more details');
    }
  }

  async sendConfirmationEmail(email: ConfirmationEmailDto): Promise<string> {
    try {
      if (!Boolean(process.env.SMTP_DOMAIN)) {
        return;
      }
      const token = this.jwtService.sign(
        { email: email.to },
        {
          secret: process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET,
          expiresIn: '2100s',
        },
      );

      const url = `${process.env.FRONTEND_URL}/token/${token}`;

      const renderedTemplate = this._confirmMailTemplate(
        url,
        email.userName,
        email.language,
      );
      const plainText = `Welcome to ${process.env.INSTANCE_NAME}. To confirm the email address, click here: ${url}`;
      await this.sendMail({
        to: email.to,
        subject: email.subject,
        text: plainText,
        body: renderedTemplate,
      });

      return url;
    } catch (error) {
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException('an error occurred', error);
    }
  }

  async sendMail(content: {
    subject: string;
    to: string;
    text: string;
    body: string;
  }): Promise<void> {
    try {
      await this.mailTransport.sendMail({
        to: content.to,
        subject: `[${process.env.INSTANCE_NAME}] ${content.subject}`,
        text: content.text,
        html: content.body,
      });
      this.logger.log(
        `email sent to : ${content.to} with subject ${content.subject}`,
      );
    } catch (error) {
      this.logger.error('Error sending email', error);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new InternalServerErrorException('Failed to send email', error);
    }
  }

  async sendResetPasswordLink(email: ResetPasswordEmailDto): Promise<void> {
    const url = `${process.env.FRONTEND_URL}/reset-password/${email.token}`;

    const renderedTemplate = this._passwordResetTemplate(
      url,
      email.userName,
      email.language,
    );
    const plainText = `Hi, \\nTo reset your password, click here: ${url}`;

    return await this.sendMail({
      to: email.to,
      subject: 'Reset password',
      text: plainText,
      body: renderedTemplate,
    });
  }
}
