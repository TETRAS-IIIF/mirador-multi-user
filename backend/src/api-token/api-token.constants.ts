/** Every personal access token starts with this, so the guard can tell it from a login JWT. */
export const API_TOKEN_PREFIX = 'mmu_pat_';

/** Characters of the token kept in clear, to tell tokens apart in the list. */
export const API_TOKEN_SHOWN_LENGTH = API_TOKEN_PREFIX.length + 4;

/** At most this many tokens per user. */
export const API_TOKENS_MAX_PER_USER = 20;

/** `lastUsedAt` is written at most once per this delay, per token. */
export const API_TOKEN_LAST_USED_RESOLUTION_MS = 60_000;

export enum ApiTokenScope {
  /** GET and HEAD only. */
  READ = 'read',
  /** Every method. */
  WRITE = 'write',
}
