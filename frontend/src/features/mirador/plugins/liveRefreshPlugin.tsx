/* eslint-disable @typescript-eslint/no-explicit-any -- Mirador's Redux state is untyped. */
import { useEffect, useRef } from 'react';
import { getConfig, getVisibleCanvasIds, receiveAnnotation } from 'mirador';
import { getShowDrafts } from '../../assistant/draftsState.ts';
import MMUAdapter from '../adapter/MMUAdapter';
import { getPageVersions } from '../api/annotationApi.ts';

/**
 * Keeps the viewer up to date with what others save on the same canvases.
 *
 * The realtime client (realtimeClient.ts) pushes events; this plugin is the
 * safety net behind it: every `LIVE_REFRESH_MS`, while the tab is visible,
 * it asks for a small version token of each visible canvas's page, and
 * re-reads only the pages whose token moved; Mirador is updated only when
 * such a page differs from what it shows. It keeps polling when the socket
 * is disconnected or a catch-up failed, and pauses while an annotation is
 * being edited in the window, so the editor is never disturbed (a save over
 * someone else's change is refused by the server instead).
 */

export const LIVE_REFRESH_MS = 60000;

type Dispatch = (action: unknown) => void;

export const pageIdOf = (canvasId: string) => `${canvasId}/annotationPage`;

/** The canvas id of an annotation page id (`<canvasId>/annotationPage`). */
export function canvasIdOfPage(pageId: string): string | null {
  const suffix = '/annotationPage';
  return pageId.endsWith(suffix) ? pageId.slice(0, -suffix.length) : null;
}

/** Stable summary of a page's annotations, to tell whether it changed. */
export function pageFingerprint(page: any): string {
  return JSON.stringify(page?.items ?? []);
}

/** True when the window has an annotation editor open. */
export function isEditing(state: any, windowId: string): boolean {
  const ids: string[] = state?.windows?.[windowId]?.companionWindowIds ?? [];
  return ids.some(
    (id) => state?.companionWindows?.[id]?.content === 'annotationCreation',
  );
}

/** Pages of the visible canvases as Mirador holds them now (same objects). */
export function storedPages(state: any, canvasIds: string[]) {
  return Object.fromEntries(
    canvasIds.map((id) => [id, state?.annotations?.[id]?.[pageIdOf(id)]?.json]),
  );
}

/** Page tokens last seen, for one drafts setting (see `refreshChanged`). */
export type KnownVersions = { drafts: boolean; tokens: Map<string, string> };

export const newKnownVersions = (): KnownVersions => ({
  drafts: false,
  tokens: new Map(),
});

/** The server refuses more pages per call. */
const VERSION_BATCH = 50;

async function pageVersions(
  projectId: number,
  pageIds: string[],
  drafts: boolean,
) {
  const batches: string[][] = [];
  for (let i = 0; i < pageIds.length; i += VERSION_BATCH) {
    batches.push(pageIds.slice(i, i + VERSION_BATCH));
  }
  const results = await Promise.all(
    batches.map((ids) => getPageVersions(projectId, ids, drafts)),
  );
  return Object.assign({}, ...results) as Record<string, string>;
}

/**
 * Asks for the version tokens of the canvases' pages (one small request),
 * re-reads only the pages whose token differs from the one last seen in
 * `known`, and dispatches those that differ from what Mirador holds.
 * A canvas seen for the first time is re-read once.
 */
export async function refreshChanged(
  dispatch: Dispatch,
  projectId: number,
  canvasIds: string[],
  stored: Record<string, any>,
  known: KnownVersions = newKnownVersions(),
) {
  const drafts = getShowDrafts(projectId);
  if (known.drafts !== drafts) {
    known.drafts = drafts;
    known.tokens.clear();
  }
  const versions = await pageVersions(
    projectId,
    canvasIds.map(pageIdOf),
    drafts,
  );
  await Promise.all(
    canvasIds.map(async (canvasId) => {
      // No annotation at all: no token.
      const token = versions[pageIdOf(canvasId)] ?? '';
      if (known.tokens.get(canvasId) === token) return;
      const adapter = new MMUAdapter(projectId, pageIdOf(canvasId), '', {
        showDrafts: () => drafts,
      });
      const page = await adapter.all();
      known.tokens.set(canvasId, token);
      if (pageFingerprint(page) !== pageFingerprint(stored[canvasId])) {
        dispatch(receiveAnnotation(canvasId, adapter.annotationPageId, page));
      }
    }),
  );
}

type Props = {
  projectId: number;
  canvasIds: string[];
  editing: boolean;
  pages: Record<string, any>;
  dispatch: Dispatch;
};

// eslint-disable-next-line react-refresh/only-export-components -- Mirador plugin component
function LiveRefresh({
  projectId,
  canvasIds,
  editing,
  pages,
  dispatch,
}: Props) {
  // Read inside the timer: the latest values, without restarting it.
  const latest = useRef({ canvasIds, editing, pages });
  latest.current = { canvasIds, editing, pages };

  useEffect(() => {
    if (!projectId) return;
    let busy = false;
    const known = newKnownVersions();
    const timer = setInterval(() => {
      const { canvasIds: ids, editing: paused, pages: stored } = latest.current;
      if (busy || paused || ids.length === 0) return;
      if (document.visibilityState === 'hidden') return;
      busy = true;
      refreshChanged(dispatch, projectId, ids, stored, known)
        .catch(() => undefined) // Offline or logged out: try again later.
        .finally(() => {
          busy = false;
        });
    }, LIVE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [projectId, dispatch]);

  return null;
}

const mapStateToProps = (state: any, { windowId }: { windowId: string }) => {
  const canvasIds: string[] = getVisibleCanvasIds(state, { windowId }) ?? [];
  return {
    projectId: Number(getConfig(state).projectId) || 0,
    canvasIds,
    editing: isEditing(state, windowId),
    pages: storedPages(state, canvasIds),
  };
};

export const liveRefreshPlugin = {
  component: LiveRefresh,
  mapDispatchToProps: (dispatch: Dispatch) => ({ dispatch }),
  mapStateToProps,
  mode: 'add',
  target: 'WindowTopBarPluginArea',
};
