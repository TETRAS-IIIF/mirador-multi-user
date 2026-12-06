/* eslint-disable @typescript-eslint/no-explicit-any -- Mirador's Redux state and OSD viewer are untyped. */
import { useSyncExternalStore } from 'react';
import { ListItemIcon, ListItemText, MenuItem, Switch } from '@mui/material';
import { getConfig, getVisibleCanvasIds, receiveAnnotation } from 'mirador';
import { useTranslation } from 'react-i18next';
import {
  getShowDrafts,
  setShowDrafts,
  subscribeShowDrafts,
} from '../../assistant/draftsState.ts';
import MMUAdapter from '../adapter/MMUAdapter';

/**
 * Mirador plugin for draft annotations (suggestions waiting for review): a
 * "Show drafts" switch in the window menu. Drafts are reviewed in the
 * annotation list (MAEV's Accept / Reject), on the Annotations page or in the
 * assistant.
 */

type Dispatch = (action: unknown) => void;

const useShowDrafts = (projectId: number) =>
  useSyncExternalStore(subscribeShowDrafts, () => getShowDrafts(projectId));

/** Reloads the visible canvases so drafts appear or disappear. */
async function reloadCanvases(
  dispatch: Dispatch,
  projectId: number,
  canvasIds: string[],
) {
  await Promise.all(
    canvasIds.map(async (canvasId) => {
      const adapter = new MMUAdapter(
        projectId,
        `${canvasId}/annotationPage`,
        '',
        { showDrafts: () => getShowDrafts(projectId) },
      );
      const page = await adapter.all();
      dispatch(receiveAnnotation(canvasId, adapter.annotationPageId, page));
    }),
  );
}

type PluginProps = {
  projectId: number;
  canvasIds: string[];
  dispatch: Dispatch;
};

// eslint-disable-next-line react-refresh/only-export-components -- Mirador plugin component
function ShowDraftsMenuItem({
  projectId,
  canvasIds,
  dispatch,
}: PluginProps & { handleClose?: () => void }) {
  const { t } = useTranslation();
  const show = useShowDrafts(projectId);
  if (!projectId) return null;
  const toggle = () => {
    setShowDrafts(projectId, !show);
    reloadCanvases(dispatch, projectId, canvasIds).catch(console.error);
  };
  return (
    <MenuItem onClick={toggle} data-testid="show-drafts-menu-item">
      <ListItemIcon>
        <Switch size="small" checked={show} edge="start" tabIndex={-1} />
      </ListItemIcon>
      <ListItemText primary={t('assistant.showDrafts')} />
    </MenuItem>
  );
}

const mapStateToProps = (state: any, { windowId }: { windowId: string }) => ({
  projectId: Number(getConfig(state).projectId) || 0,
  canvasIds: (getVisibleCanvasIds(state, { windowId }) ?? []) as string[],
});

const mapDispatchToProps = (dispatch: Dispatch) => ({ dispatch });

export const showDraftsMenuPlugin = {
  component: ShowDraftsMenuItem,
  mapDispatchToProps,
  mapStateToProps,
  mode: 'add',
  target: 'WindowTopBarPluginMenu',
};

export const draftsPlugins = [showDraftsMenuPlugin];
