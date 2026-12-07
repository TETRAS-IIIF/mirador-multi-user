import { describe, expect, it } from 'vitest';
import {
  canRetry,
  errorKind,
  errorMessage,
  errorStatus,
  HttpError,
  isNetworkError,
  throwIfNotOk,
} from './errorMessage.ts';

const t = (key: string) => key;

describe('errorMessage', () => {
  it.each([
    [401, 'signedOut'],
    [403, 'forbidden'],
    [404, 'notFound'],
    [410, 'notFound'],
    [409, 'conflict'],
    [413, 'tooLarge'],
    [429, 'tooMany'],
    [400, 'invalid'],
    [422, 'invalid'],
    [500, 'server'],
    [503, 'server'],
  ])('status %i → %s', (status, kind) => {
    const error = new HttpError(status);
    expect(errorKind(error)).toBe(kind);
    expect(errorMessage(error, t)).toBe(`requestError.${kind}`);
  });

  it('tells the user to check the connection when fetch itself failed', () => {
    const error = new TypeError('Failed to fetch');
    expect(isNetworkError(error)).toBe(true);
    expect(errorMessage(error, t)).toBe('requestError.offline');
    expect(canRetry(error)).toBe(true);
  });

  it('falls back to a generic next step for errors without a status', () => {
    expect(errorMessage(new Error('boom'), t)).toBe('requestError.unknown');
    expect(errorMessage(undefined, t)).toBe('requestError.unknown');
    expect(errorMessage(new TypeError('x is undefined'), t)).toBe(
      'requestError.unknown',
    );
  });

  it('reads the status of the app errors and of server bodies', () => {
    expect(errorStatus(Object.assign(new Error(), { status: 403 }))).toBe(403);
    expect(errorStatus({ statusCode: 404, message: 'Not Found' })).toBe(404);
    expect(errorStatus(Object.assign(new Error(), { code: 409 }))).toBe(409);
    // A string code (EMAIL_NOT_CONFIRMED...) or a success status is not one.
    expect(errorStatus({ code: 'EMAIL_NOT_CONFIRMED' })).toBeUndefined();
    expect(errorStatus({ status: 200 })).toBeUndefined();
  });

  it('offers Retry only when repeating the request can help', () => {
    expect(canRetry(new HttpError(500))).toBe(true);
    expect(canRetry(new HttpError(429))).toBe(true);
    expect(canRetry(new Error('?'))).toBe(true);
    expect(canRetry(new HttpError(400))).toBe(false);
    expect(canRetry(new HttpError(401))).toBe(false);
    expect(canRetry(new HttpError(403))).toBe(false);
    expect(canRetry(new HttpError(404))).toBe(false);
    expect(canRetry(new HttpError(409))).toBe(false);
  });

  it('throwIfNotOk throws an HttpError with the status', () => {
    const ok = new Response('{}', { status: 200 });
    expect(throwIfNotOk(ok)).toBe(ok);
    try {
      throwIfNotOk(new Response('', { status: 403 }), 'Group creation');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect(errorStatus(error)).toBe(403);
    }
  });
});
