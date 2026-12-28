export enum ErrorCode {
  EMAIL_NOT_CONFIRMED = 'EMAIL_NOT_CONFIRMED',
  SUBSCRIPTION_REQUIRED = 'SUBSCRIPTION_REQUIRED',
  SUBSCRIPTION_CHECK_UNAVAILABLE = 'SUBSCRIPTION_CHECK_UNAVAILABLE',
  ACCOUNT_SUSPENDED = 'ACCOUNT_SUSPENDED',
}

/** An error carrying the backend's `code` (and subscription link, if any). */
export type BackendError = Error & {
  code?: string | number;
  subscriptionUrl?: string | null;
};

export const backendError = (
  data: { message?: string; code?: string; subscriptionUrl?: string | null },
  fallback: string,
): BackendError => {
  const error = new Error(data?.message || fallback) as BackendError;
  if (data?.code) error.code = data.code;
  if (data?.subscriptionUrl) error.subscriptionUrl = data.subscriptionUrl;
  return error;
};
