import storage from '../../../utils/storage.ts';

type OpenIdLoginParams = {
  code: string;
  state?: string | null;
  iss?: string | null;
};

/** Error of the code exchange, with the HTTP status and backend error code. */
export class OpenIdLoginError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly error?: string,
    /** Backend `code`, e.g. SUBSCRIPTION_REQUIRED. */
    readonly code?: string,
    readonly subscriptionUrl?: string | null,
  ) {
    super(message);
  }
}

export const openIdLogin = async ({
  code,
  state,
  iss,
}: OpenIdLoginParams) => {
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/auth/openid-exchange`,
    {
      method: 'POST',
      // Sends the httpOnly login cookie (state, nonce, PKCE verifier and
      // redirect URI) set by the backend when the login started.
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        code,
        ...(state && { state }),
        ...(iss && { iss }),
      }),
    },
  );

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new OpenIdLoginError(
      data.message || 'OpenID login failed',
      response.status,
      data.error,
      data.code,
      data.subscriptionUrl,
    );
  }

  storage.setToken(data.access_token);
  return data;
};
