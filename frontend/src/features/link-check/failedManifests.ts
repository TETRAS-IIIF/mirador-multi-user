/** The part of Mirador's store the banner reads. */
export interface MiradorStore {
  getState: () => {
    manifests?: Record<string, { error?: unknown; isFetching?: boolean }>;
  };
  subscribe: (listener: () => void) => () => void;
}

/** URLs of the manifests Mirador failed to load. */
export const failedManifestUrls = (
  state: ReturnType<MiradorStore['getState']>,
): string[] =>
  Object.entries(state.manifests ?? {})
    .filter(([, manifest]) => manifest?.error && !manifest.isFetching)
    .map(([url]) => url);
