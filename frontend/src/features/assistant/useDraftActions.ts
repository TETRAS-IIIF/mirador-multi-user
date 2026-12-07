import { type Dispatch, type SetStateAction, useState } from 'react';
import { addCompanionWindow } from 'mirador';
import { useTranslation } from 'react-i18next';
import { updateAnnotation } from '../mirador/api/annotationApi.ts';
import { reviewWithUndo } from '../annotations/reviewUndo.tsx';
import {
  type DraftEvent,
  type Item,
  withDraftState,
  withEditedDraft,
} from './chatItems.ts';
import { withEditedContent } from './draftEdit.ts';
import {
  activeWindow,
  refreshCanvas,
  runViewerAction,
} from './viewerBridge.ts';

interface UseDraftActionsOptions {
  /** The open project, if any. Each draft keeps the project it was written in. */
  projectId?: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
  showDrafts: () => boolean;
  setItems: Dispatch<SetStateAction<Item[]>>;
  /** Called once a draft was accepted or rejected. */
  onDecided: () => void;
}

/** Accept, reject and edit the drafts shown in the conversation. */
export function useDraftActions({
  projectId,
  viewer,
  showDrafts,
  setItems,
  onDecided,
}: UseDraftActionsOptions) {
  const { t } = useTranslation();
  /** Draft being edited in its card, and whether it's being saved. */
  const [editingDraft, setEditingDraft] = useState<string | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);

  const actionFailed = (error: unknown) => {
    console.error(error);
    setItems((prev) => [
      ...prev,
      { kind: 'error', message: t('assistant.actionFailed') },
    ]);
  };

  /** The draft's project; the viewer only shows it when that project is open. */
  const projectOf = (draft: DraftEvent) => draft.projectId ?? projectId;
  const refresh = (draft: DraftEvent) => {
    const project = projectOf(draft);
    return project !== undefined && project === projectId
      ? refreshCanvas(viewer, project, draft.canvasId, showDrafts)
      : Promise.resolve();
  };

  const decideDraft = async (draft: DraftEvent, accept: boolean) => {
    const project = projectOf(draft);
    if (project === undefined) return;
    let firstCall = true;
    try {
      const outcome = await reviewWithUndo(
        accept ? 'accept' : 'reject',
        [{ projectId: project, id: draft.annotationId }],
        {
          t,
          onChanged: async (result) => {
            if (result.done.length === 0) return;
            // The action, then an undo: the card shows the draft as waiting
            // again.
            const state = firstCall
              ? accept
                ? 'accepted'
                : 'rejected'
              : 'pending';
            firstCall = false;
            setItems((prev) => withDraftState(prev, draft.annotationId, state));
            await refresh(draft);
            onDecided();
          },
        },
      );
      if (outcome.failed.length) actionFailed(outcome.failed[0].message);
    } catch (error) {
      actionFailed(error);
    }
  };

  /** Saves the text and tags edited in the card; optionally accepts. */
  const saveDraftEdit = async (
    draft: DraftEvent,
    text: string,
    tags: string[],
    accept: boolean,
  ) => {
    const project = projectOf(draft);
    if (project === undefined) return;
    setSavingDraft(true);
    try {
      const row = await updateAnnotation(project, draft.annotationId, {
        content: withEditedContent(draft.annotation, text, tags),
      });
      const edited = { ...draft, annotation: row.content };
      setItems((prev) => withEditedDraft(prev, edited));
      setEditingDraft(null);
      if (accept) await decideDraft(edited, true);
      else await refresh(draft);
    } catch (error) {
      actionFailed(error);
    } finally {
      setSavingDraft(false);
    }
  };

  /** Opens the draft in the annotation editor of the viewer. */
  const editDraft = (draft: DraftEvent) => {
    const window = activeWindow(viewer);
    if (!window) return;
    runViewerAction(viewer, 'open_canvas', { canvas_id: draft.canvasId });
    viewer.store.dispatch(
      addCompanionWindow(window.id, {
        annotationid: draft.annotationId,
        content: 'annotationCreation',
        position: 'right',
      }),
    );
  };

  return {
    editingDraft,
    setEditingDraft,
    savingDraft,
    decideDraft,
    saveDraftEdit,
    editDraft,
  };
}
