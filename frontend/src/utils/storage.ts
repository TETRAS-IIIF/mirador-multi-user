const storagePrefix = 'Mirador-multi-user-';

const getLocalStorage = (): Storage | undefined =>
  typeof window !== 'undefined' ? window.localStorage : undefined;

type TokenListener = (token: string | null) => void;

const tokenListeners = new Set<TokenListener>();

const notifyTokenChange = (token: string | null) => {
  tokenListeners.forEach((listener) => listener(token));
};

const storage = {
  getToken: () => {
    const token = getLocalStorage()?.getItem(`${storagePrefix}token`);
    return token ? JSON.parse(token) : null;
  },
  setToken: (token: string) => {
    if (token == undefined) {
      console.error('token is undefined');
      return;
    }
    getLocalStorage()?.setItem(`${storagePrefix}token`, JSON.stringify(token));
    notifyTokenChange(token);
  },
  clearToken: () => {
    getLocalStorage()?.removeItem(`${storagePrefix}token`);
    notifyTokenChange(null);
  },
  setIsImpersonating: (value: boolean) => {
    getLocalStorage()?.setItem(
      `${storagePrefix}is_impersonating`,
      JSON.stringify(value),
    );
  },
  setUserEmail: (mail: string) => {
    getLocalStorage()?.setItem(`${storagePrefix}user_mail`, mail);
  },
  getUserEmail: () => {
    return getLocalStorage()?.getItem(`${storagePrefix}user_mail`) ?? null;
  },
  clearUserEmail: () => {
    getLocalStorage()?.removeItem(`${storagePrefix}user_mail`);
  },
};

/**
 * Listen for token changes: a renewed JWT (login, OIDC, impersonation), a
 * cleared one (logout), or a change made in another tab. Used by the
 * realtime client to re-handshake the socket, never keeping it alive on an
 * expired token. Returns an unsubscribe function.
 */
export const onTokenChange = (listener: TokenListener): (() => void) => {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
};

// Another tab renewed or cleared the token: localStorage is shared, but the
// listeners above only fire in the tab that made the change.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === `${storagePrefix}token`) {
      notifyTokenChange(storage.getToken());
    }
  });
}

export default storage;
