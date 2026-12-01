// A code the backend refuses with 401 `login_required` (no login started by
// MMU in this browser, e.g. a login started by the authorization app, or a
// state/nonce mismatch) restarts a login from MMU once. With an open
// identity provider session this is a silent round trip. The guard stops a
// loop when the login cookie cannot be stored or sent.
export const OIDC_LOGIN_RESTART_KEY = 'Mirador-multi-user-oidc-login-restart';
export const OIDC_LOGIN_RESTART_WINDOW_MS = 2 * 60 * 1000;

/** True (and records the restart) when no restart happened recently. */
export function claimOidcLoginRestart(now: number = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(OIDC_LOGIN_RESTART_KEY));
    if (last && now - last < OIDC_LOGIN_RESTART_WINDOW_MS) return false;
    sessionStorage.setItem(OIDC_LOGIN_RESTART_KEY, String(now));
    return true;
  } catch {
    return false;
  }
}

export function clearOidcLoginRestart() {
  try {
    sessionStorage.removeItem(OIDC_LOGIN_RESTART_KEY);
  } catch {
    // sessionStorage unavailable: nothing to clear
  }
}
