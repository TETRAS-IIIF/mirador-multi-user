import { ArgumentsHost, InternalServerErrorException } from '@nestjs/common';
import { InternalServerErrorFilter } from './InternalServerErrorExceptionFilter';
import { REDACTED } from './error-notification.utils';

describe('InternalServerErrorFilter', () => {
  const makeHost = (request: any) => {
    const response = {
      headersSent: false,
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    const host = {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => request,
      }),
    } as unknown as ArgumentsHost;
    return { host, response };
  };

  let emailService: { sendInternalServerErrorNotification: jest.Mock };
  let userService: { findOne: jest.Mock };
  let filter: InternalServerErrorFilter;

  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    emailService = {
      sendInternalServerErrorNotification: jest
        .fn()
        .mockResolvedValue(undefined),
    };
    userService = {
      findOne: jest.fn().mockResolvedValue({ id: 4, mail: 'u@x.y', name: 'U' }),
    };
    filter = new InternalServerErrorFilter(
      emailService as any,
      userService as any,
    );
  });

  afterEach(() => jest.restoreAllMocks());

  it('mails a redacted body and no request headers', async () => {
    const request = {
      url: '/auth/reset-password?token=abc',
      method: 'POST',
      headers: { authorization: 'Bearer secret-jwt', cookie: 'sid=1' },
      body: {
        token: 'reset-token',
        password: 'hunter2',
        nested: { code: 'c' },
      },
      user: { sub: 4 },
    };
    const { host, response } = makeHost(request);

    await filter.catch(new InternalServerErrorException('boom'), host);

    expect(response.status).toHaveBeenCalledWith(500);
    const details =
      emailService.sendInternalServerErrorNotification.mock.calls[0][0];
    expect(details.body).toEqual({
      token: REDACTED,
      password: REDACTED,
      nested: { code: REDACTED },
    });
    expect(details.url).not.toContain('abc');
    expect(details).not.toHaveProperty('headers');
    expect(JSON.stringify(details)).not.toMatch(
      /hunter2|reset-token|secret-jwt|sid=1/,
    );
    expect(details.user).toEqual({ id: 4, email: 'u@x.y', name: 'U' });
    // The live request is left untouched for any other handler.
    expect(request.body.password).toBe('hunter2');
  });

  it('answers before the mail is sent, and still answers if the mail fails', async () => {
    let rejectMail: (error: Error) => void;
    emailService.sendInternalServerErrorNotification.mockReturnValue(
      new Promise((_, reject) => {
        rejectMail = reject;
      }),
    );
    const { host, response } = makeHost({
      url: '/x',
      method: 'GET',
      body: {},
    });

    const done = filter.catch(new InternalServerErrorException('boom'), host);
    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 500, path: '/x' }),
    );

    rejectMail(new Error('SMTP down'));
    await expect(done).resolves.toBeUndefined();
  });

  it('still answers when the user lookup fails', async () => {
    userService.findOne.mockRejectedValue(new Error('db down'));
    const { host, response } = makeHost({
      url: '/x',
      method: 'GET',
      body: {},
      user: { sub: 1 },
    });

    await expect(
      filter.catch(new InternalServerErrorException('boom'), host),
    ).resolves.toBeUndefined();
    expect(response.status).toHaveBeenCalledWith(500);
  });
});
