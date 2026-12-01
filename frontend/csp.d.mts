type Env = Record<string, string | undefined>;

export declare const CSP_MODES: readonly ['report-only', 'enforce', 'off'];
export declare function cspMode(env: Env): 'report-only' | 'enforce' | 'off';
export declare function cspHeaderName(env: Env): string | null;
export declare function buildCsp(env: Env, options?: { dev?: boolean }): string;
export declare function cspHeaders(
  env: Env,
  options?: { dev?: boolean },
): Record<string, string>;
export declare function serveConfig(env: Env): {
  headers?: { source: string; headers: { key: string; value: string }[] }[];
};
