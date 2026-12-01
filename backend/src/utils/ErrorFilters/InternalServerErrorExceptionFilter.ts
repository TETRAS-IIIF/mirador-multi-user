import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  InternalServerErrorException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { EmailServerService } from '../email/email.service';
import { UsersService } from '../../BaseEntities/users/users.service';
import {
  redactSensitive,
  redactString,
  redactUrl,
} from './error-notification.utils';

interface AuthenticatedRequest extends Request {
  user?: any;
}

@Catch(InternalServerErrorException)
export class InternalServerErrorFilter implements ExceptionFilter {
  constructor(
    private readonly emailService: EmailServerService,
    private readonly userService: UsersService,
  ) {}

  catch(exception: InternalServerErrorException, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<AuthenticatedRequest>();
    const status = exception.getStatus ? exception.getStatus() : 500;

    console.error('Internal server error:', redactString(exception.message));

    // Answer first: the notification mail must never delay or prevent it.
    if (!response.headersSent) {
      response.status(status).json({
        statusCode: status,
        timestamp: new Date().toISOString(),
        path: redactUrl(request.url),
      });
    }

    return this.notify(exception, request).catch((error) => {
      console.error(
        'Failed to send error notification email:',
        error?.message ?? error,
      );
    });
  }

  private async notify(
    exception: InternalServerErrorException,
    request: AuthenticatedRequest,
  ): Promise<void> {
    const user = request.user?.sub
      ? await this.userService.findOne(request.user.sub)
      : null;

    // Only the redacted body goes out: no headers (Authorization, cookies),
    // no password, token or code fields at any depth.
    await this.emailService.sendInternalServerErrorNotification({
      message: redactString(exception.message ?? ''),
      url: redactUrl(request.url),
      method: request.method,
      timestamp: new Date().toISOString(),
      body: redactSensitive(request.body),
      user: {
        id: user?.id ?? 0,
        email: user?.mail ?? 'unknown',
        name: user?.name ?? 'unknown',
      },
      stack: redactString(exception.stack ?? ''),
    });
  }
}
