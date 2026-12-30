/**
 * Plain-language messages for failed requests: what the user can do next.
 * Pair with `toastError` (toastError.tsx) to show them with a Retry button.
 */

/** The `t` of react-i18next, narrowed to what these helpers use. */
export type ErrorT = (key: string) => string;

/** A request the server answered with an error status. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message = `Request failed (${status})`,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

/** Throws an HttpError when the response is not 2xx. */
export const throwIfNotOk = (response: Response, what = 'Request') => {
  if (!response.ok) {
    throw new HttpError(
      response.status,
      `${what} failed (${response.status})`,
    );
  }
  return response;
};

/**
 * The HTTP status carried by an error, if any. Reads `status` (HttpError,
 * AnnotationApiError, MediaActionError, ManifestSaveError...) or a numeric
 * `statusCode` / `code`.
 */
export const errorStatus = (error: unknown): number | undefined => {
  if (!error || typeof error !== 'object') return undefined;
  const { status, statusCode, code } = error as Record<string, unknown>;
  for (const value of [status, statusCode, code]) {
    if (typeof value === 'number' && value >= 400 && value < 600) return value;
  }
  return undefined;
};

/** fetch() itself failed: offline, server down, CORS. */
export const isNetworkError = (error: unknown) =>
  error instanceof TypeError &&
  /fetch|network|load failed/i.test(error.message);

export type ErrorKind =
  | 'signedOut'
  | 'planLimit'
  | 'forbidden'
  | 'notFound'
  | 'conflict'
  | 'tooLarge'
  | 'tooMany'
  | 'invalid'
  | 'server'
  | 'offline'
  | 'unknown';

export const errorKind = (error: unknown): ErrorKind => {
  if (isNetworkError(error)) return 'offline';
  const status = errorStatus(error);
  if (status === undefined) return 'unknown';
  if (status === 401) return 'signedOut';
  // The backend's PLAN_LIMIT: allowed, but not in the owner's plan.
  if (status === 402) return 'planLimit';
  if (status === 403) return 'forbidden';
  if (status === 404 || status === 410) return 'notFound';
  if (status === 409) return 'conflict';
  if (status === 413) return 'tooLarge';
  if (status === 429) return 'tooMany';
  if (status >= 500) return 'server';
  return 'invalid';
};

/** The next step for the user, in plain words (no status code). */
export const errorMessage = (error: unknown, t: ErrorT) =>
  t(`requestError.${errorKind(error)}`);

/**
 * Repeating the same request can succeed: the server or the network had a
 * problem. Not for refused rights, missing items or invalid input.
 */
export const canRetry = (error: unknown) =>
  ['server', 'offline', 'tooMany', 'unknown'].includes(errorKind(error));
