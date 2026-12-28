import { json } from 'express';
import type { IncomingMessage } from 'http';
import { WEBHOOK_PATH } from '../billing/stripe-catalog';

/** A request whose body was also kept as received. */
export type RawBodyRequest = IncomingMessage & { rawBody?: Buffer };

/**
 * JSON parser of the API. Stripe signs the exact bytes it sends, so the body
 * of its webhook is also kept as received; others are not, to save memory.
 */
export const jsonBody = (limit: string) =>
  json({
    limit,
    verify: (request: RawBodyRequest, _response, body) => {
      if (request.url?.split('?')[0] === WEBHOOK_PATH) request.rawBody = body;
    },
  });
