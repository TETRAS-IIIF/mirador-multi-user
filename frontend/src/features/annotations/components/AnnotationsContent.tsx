import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Box,
  SpeedDial,
  SpeedDialAction,
  SpeedDialIcon,
  Tab,
  Tabs,
} from '@mui/material';
import WorkIcon from '@mui/icons-material/Work';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';

import { Project } from '../../projects/types/types';
import IState from '../../mirador/interface/IState';
import { reviewWithUndo } from '../reviewUndo';
import { ITEM_RIGHTS } from '../../../utils/mmu_types';

import {
  countActiveFilters,
  useAnnotationSearch,
} from '../hooks/useAnnotationSearch';
import {
  AnnotationsEmptyState,
  ReviewEmptyState,
} from '../../../components/elements/ListEmptyStates.tsx';
import type { AnnotationsTab } from '../annotationSearchUrl';
import {
  confidenceChoiceOf,
  registerAnnotationFilters,
} from '../../assistant/uiBridge.ts';
import { isDraft, useDraftActions } from '../hooks/useDraftActions';
import { useFocusedAnnotation } from '../hooks/useFocusedAnnotation';
import { useReviewKeyboard } from '../hooks/useReviewKeyboard';
import { Annotation } from '../types';
import { setPendingAnnotation } from '../pendingAnnotation';
import { AnnotationDetailPanel } from './AnnotationDetailPanel';
import { AnnotationEditDialog } from './AnnotationEditDialog';
import { AssistantRunsView } from './AssistantRunsView';
import { RejectDialog } from './RejectDialog';
import { BulkTagDialog } from './BulkTagDialog';
import { useTagActions } from '../hooks/useTagActions';
import { useDescriptionEdit } from '../hooks/useDescriptionEdit';
import { descriptionOf } from '../descriptionEdit';
import { useOpenProject } from '../../projects/hooks/useOpenProject';
import { AnnotationFilters } from './AnnotationFilters';
import { BulkActionToolbar } from './BulkActionToolbar';
import { ConfirmBulkDeleteDialog } from './ConfirmBulkDeleteDialog';
import { AnnotationTable } from './AnnotationTable';
import { AnnotationsReviewQueue } from './AnnotationsReviewQueue';
import { MMUModal } from '../../../components/elements/modal';
import { ModalProjectAlreadyOpenByUser } from '../../projects/components/ModalProjectAlreadyOpenByUser';
import {
  downloadAnnotationsAsZip,
  getAnnotationCanvasId,
  getAnnotationId,
  toContent,
} from '../annotationUtils.ts';

/** The list keeps at least this height (px), however low the window is. */
const LIST_MIN_HEIGHT = 240;

interface AnnotationsContentProps {
  userProjects: Project[];
  setSelectedProjectId: (id: number) => void;
  handleSetMiradorState: (state: IState | undefined) => void;
  /** Shows the projects list, as the side menu's "Projects" entry does. */
  showProjects: () => void;
}

export function AnnotationsContent({
  userProjects,
  setSelectedProjectId,
  handleSetMiradorState,
  showProjects,
}: AnnotationsContentProps) {
  const { t } = useTranslation();

  const search = useAnnotationSearch(userProjects);
  const { annotations, loading, refresh } = search;
  const [speedDialOpen, setSpeedDialOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const {
    openProject,
    openModalConfirmReopenProject,
    setOpenModalConfirmReopenProject,
    confirmForceOpen,
    cancelForceOpen,
  } = useOpenProject({
    setSelectedProjectId,
    handleSetMiradorState,
  });

  const draftActions = useDraftActions(refresh);
  /** Drafts being rejected (the reason dialog is open), and how. */
  const [rejecting, setRejecting] = useState<{
    annos: Annotation[];
    fromPanel: boolean;
    bulk: boolean;
  } | null>(null);

  const writable = useMemo(
    () =>
      new Set(
        userProjects
          .filter(
            (p) =>
              p.rights === ITEM_RIGHTS.ADMIN || p.rights === ITEM_RIGHTS.EDITOR,
          )
          .map((p) => String(p.id)),
      ),
    [userProjects],
  );

  // The tab is in the address (`?tab=review`): back/forward and links.
  const reviewing = search.tab === 'review';
  const runsOpen = search.tab === 'runs';
  const { showTab } = search;

  // Empty results: filters to clear (the review tab's "drafts" is not one),
  // or what the page is for. Users who may only read get no "annotate" step.
  const filtered =
    search.filters.q.trim() !== '' ||
    countActiveFilters({
      ...search.filters,
      status: reviewing ? '' : search.filters.status,
    }) > 0;
  const clearFilters = () => {
    search.setFilters({ q: '' });
    search.resetFilters();
  };
  const canAnnotate = userProjects.length === 0 || writable.size > 0;

  // The assistant sets the filters (they replace the current ones), and the
  // list is shown again if the runs were open.
  useEffect(
    () =>
      registerAnnotationFilters((filters) => {
        const review = filters.status === 'draft';
        showTab(review ? 'review' : 'all', {
          filters: {
            projectIds: (filters.project_ids ?? []).map(String),
            status: filters.status ?? '',
            origin: filters.origin ?? '',
            uncertain: filters.uncertain ?? false,
            tags: filters.tags ?? [],
            batchIds: (filters.batch_ids ?? []).map(String),
            confidence: confidenceChoiceOf(filters.confidence),
            q: filters.text ?? '',
          },
        });
      }),
    [showTab],
  );

  // A new page of results starts with nothing selected.
  useEffect(() => setSelected(new Set()), [annotations]);

  const allFilteredIds = useMemo(
    () => annotations.map((a, i) => getAnnotationId(a, i)),
    [annotations],
  );

  const isAllSelected =
    allFilteredIds.length > 0 && allFilteredIds.every((id) => selected.has(id));

  const isIndeterminate =
    allFilteredIds.some((id) => selected.has(id)) && !isAllSelected;

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(allFilteredIds));
    }
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleProjectClick = useCallback(
    (
      projectId: string | number,
      canvasId?: string,
      annotation?: Annotation,
    ) => {
      const project = userProjects.find(
        (p) => String(p.id) === String(projectId),
      );
      if (!project) {
        toast.error(t('annotations.errors.projectNotFound'));
        return;
      }
      if (annotation?.id && canvasId) {
        // The project view zooms on it and selects it once Mirador is up.
        setPendingAnnotation(project.id, {
          id: String(annotation.id),
          canvasId,
          target: annotation.target,
        });
      }
      openProject(project, project.userWorkspace, false, canvasId);
    },
    [userProjects, openProject, t],
  );

  // Deleting asks first, then offers to undo for a few seconds.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const selectedEditable = useMemo(
    () =>
      annotations.filter(
        (a, i) =>
          selected.has(getAnnotationId(a, i)) &&
          writable.has(String(a.projectId)),
      ),
    [annotations, selected, writable],
  );
  /** Deletes the selection in editable projects, one request per project. */
  const handleBulkDelete = async () => {
    const targets = selectedEditable
      .filter((anno) => anno.id)
      .map((anno) => ({
        projectId: Number(anno.projectId),
        id: String(anno.id),
      }));
    setSelected(new Set());
    if (targets.length) {
      await reviewWithUndo('delete', targets, { t, onChanged: refresh });
    }
  };

  const tagActions = useTagActions(refresh);
  const [bulkTagsOpen, setBulkTagsOpen] = useState(false);
  const tagSuggestions = useMemo(
    () =>
      [
        ...new Set([
          ...(search.facets?.tags ?? []),
          ...userProjects.flatMap((p) => p.tags ?? []),
        ]),
      ].sort((a, b) => a.localeCompare(b)),
    [search.facets, userProjects],
  );

  const selectedDrafts = useMemo(
    () =>
      annotations.filter(
        (a, i) =>
          selected.has(getAnnotationId(a, i)) &&
          isDraft(a) &&
          writable.has(String(a.projectId)),
      ),
    [annotations, selected, writable],
  );

  const handleBulkDownload = async () => {
    const selectedAnnotations = annotations.filter((a, i) =>
      selected.has(getAnnotationId(a, i)),
    );
    await downloadAnnotationsAsZip(selectedAnnotations.map(toContent));
  };

  const focus = useFocusedAnnotation(annotations, {
    page: search.page,
    pageSize: search.pageSize,
    total: search.total,
    setPage: search.setPage,
  });
  const [editing, setEditing] = useState<Annotation | null>(null);
  const focused = focus.focused;
  const focusedCanEdit = Boolean(
    focused && writable.has(String(focused.projectId)),
  );
  const descriptionEdit = useDescriptionEdit(refresh);
  // Id of the annotation whose description is edited in the panel: moving to
  // another annotation leaves the editor.
  const [describingId, setDescribingId] = useState<string | null>(null);
  if (describingId !== null && describingId !== focus.focusedId) {
    setDescribingId(null);
  }
  const describing = Boolean(focused && describingId === focus.focusedId);
  const describeFocused = () => {
    // Only when the panel can edit it in place (else the E dialog does).
    if (focused && focusedCanEdit && descriptionOf(toContent(focused))) {
      setDescribingId(focus.focusedId);
    }
  };
  const saveDescription = async (text: string) => {
    if (!focused) return;
    if (await descriptionEdit.saveDescription(focused, text)) {
      setDescribingId(null);
    }
  };

  const acceptFocused = async () => {
    if (!focused || !focusedCanEdit || !isDraft(focused)) return;
    focus.moveOnAfterChange();
    await draftActions.accept([focused]);
  };
  const rejectFocused = () => {
    if (!focused || !focusedCanEdit || !isDraft(focused)) return;
    setRejecting({ annos: [focused], fromPanel: true, bulk: false });
  };
  const openFocused = () => {
    if (focused) {
      handleProjectClick(
        focused.projectId,
        getAnnotationCanvasId(focused),
        focused,
      );
    }
  };

  useReviewKeyboard(
    Boolean(focused) &&
      !reviewing &&
      !runsOpen &&
      !editing &&
      !rejecting &&
      !describing &&
      !draftActions.busy,
    {
      next: focus.next,
      previous: focus.previous,
      accept: acceptFocused,
      reject: rejectFocused,
      edit: () => focused && focusedCanEdit && setEditing(focused),
      describe: describeFocused,
      open: openFocused,
      toggleSelect: () => focus.focusedId && toggleSelect(focus.focusedId),
      close: focus.close,
    },
  );

  const speedDialActions = [
    {
      icon: <WorkIcon />,
      name: t('annotations.chooseProject'),
      onClick: showProjects,
    },
  ];

  return (
    <Box
      sx={{
        width: '100%',
        // Only the list scrolls: the tabs and filters stay above it, the
        // pagination below. On a very low window the page scrolls too.
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        p: 2,
        boxSizing: 'border-box',
        overflowX: 'hidden',
        overflowY: 'auto',
      }}
    >
      <Box data-testid="annotations-header" sx={{ flexShrink: 0, pb: 1 }}>
        <Tabs
          value={search.tab}
          onChange={(_, value: AnnotationsTab) => showTab(value)}
          sx={{ mb: 1 }}
        >
          <Tab value="all" label={t('annotations.review.allTab')} />
          <Tab
            value="review"
            data-testid="review-tab"
            data-assistant-control="review-tab"
            data-assistant-target="review.open"
            label={
              <Badge
                color="warning"
                badgeContent={search.facets?.drafts ?? 0}
                max={999}
                sx={{ pr: 1.5 }}
              >
                {t('annotations.review.reviewTab')}
              </Badge>
            }
          />
          {writable.size > 0 && (
            <Tab
              value="runs"
              data-testid="runs-tab"
              label={t('annotations.runs.tab')}
            />
          )}
        </Tabs>
        {!runsOpen && (
          <Box data-assistant-control="annotation-filters">
            <AnnotationFilters
              filters={search.filters}
              onChange={search.setFilters}
              activeFilterCount={search.activeFilterCount}
              onResetFilters={search.resetFilters}
              facets={search.facets}
              userProjects={userProjects}
            />
          </Box>
        )}
      </Box>

      {runsOpen && (
        <Box sx={{ flex: 1, minHeight: LIST_MIN_HEIGHT, overflowY: 'auto' }}>
          <AssistantRunsView
            userProjects={userProjects}
            onChanged={refresh}
            onReview={(run) =>
              showTab('review', {
                filters: {
                  ...search.filters,
                  batchIds: [String(run.id)],
                  projectIds: [],
                },
                sort: { column: 'date', direction: 'asc' },
              })
            }
          />
        </Box>
      )}
      {!runsOpen && reviewing && (
        <AnnotationsReviewQueue
          annotations={annotations}
          total={search.total}
          page={search.page}
          pageSize={search.pageSize}
          onPageChange={search.setPage}
          loading={loading}
          userProjects={userProjects}
          writable={writable}
          onChanged={refresh}
          onOpen={(anno) =>
            handleProjectClick(
              anno.projectId,
              getAnnotationCanvasId(anno),
              anno,
            )
          }
          keyboard={!editing && !rejecting}
          emptyState={
            <ReviewEmptyState
              dense
              filtered={filtered}
              onClearFilters={clearFilters}
              onShowAll={() => showTab('all')}
            />
          }
        />
      )}
      {!runsOpen && !reviewing && (
        <>
          <BulkActionToolbar
            selectedCount={selected.size}
            draftCount={selectedDrafts.length}
            busy={draftActions.busy || deleting}
            onDownload={handleBulkDownload}
            onDelete={() => setConfirmingDelete(true)}
            onAccept={async () => {
              await draftActions.accept(selectedDrafts);
              setSelected(new Set());
            }}
            onReject={() =>
              setRejecting({
                annos: selectedDrafts,
                fromPanel: false,
                bulk: true,
              })
            }
            editableCount={selectedEditable.length}
            onTags={() => setBulkTagsOpen(true)}
          />
          <BulkTagDialog
            open={bulkTagsOpen}
            annotations={selectedEditable}
            suggestions={tagSuggestions}
            busy={tagActions.busy}
            onClose={() => setBulkTagsOpen(false)}
            onApply={async (add, remove) => {
              await tagActions.applyTags(selectedEditable, add, remove);
              setBulkTagsOpen(false);
              setSelected(new Set());
            }}
          />

          <Box
            sx={{
              display: 'flex',
              gap: 2,
              flex: 1,
              minHeight: LIST_MIN_HEIGHT,
            }}
          >
            <Box
              sx={{
                flex: 1,
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <AnnotationTable
                annotations={annotations}
                total={search.total}
                page={search.page}
                pageSize={search.pageSize}
                onPageChange={search.setPage}
                onPageSizeChange={search.setPageSize}
                sort={search.sort}
                onSort={search.setSort}
                loading={loading}
                fetching={search.fetching}
                selected={selected}
                searchQuery={search.filters.q}
                isAllSelected={isAllSelected}
                isIndeterminate={isIndeterminate}
                onToggleSelectAll={toggleSelectAll}
                onToggleSelect={toggleSelect}
                onProjectClick={handleProjectClick}
                userProjects={userProjects}
                onEdit={setEditing}
                focusedId={focus.focusedId}
                onFocusRow={focus.focus}
                onAccept={(anno) => draftActions.accept([anno])}
                onReject={(anno) =>
                  setRejecting({ annos: [anno], fromPanel: false, bulk: false })
                }
                actionsDisabled={draftActions.busy}
                paginationEndSpace={!focused}
                emptyState={
                  <AnnotationsEmptyState
                    dense
                    filtered={filtered}
                    onClearFilters={clearFilters}
                    canAnnotate={canAnnotate}
                    onOpenProjects={showProjects}
                  />
                }
              />
            </Box>
            {focused && (
              <AnnotationDetailPanel
                anno={focused}
                project={userProjects.find(
                  (p) => String(p.id) === String(focused.projectId),
                )}
                canEdit={focusedCanEdit}
                position={focus.position}
                busy={
                  draftActions.busy || tagActions.busy || descriptionEdit.busy
                }
                searchQuery={search.filters.q}
                onClose={focus.close}
                onPrevious={focus.previous}
                onNext={focus.next}
                onAccept={acceptFocused}
                onReject={rejectFocused}
                onEdit={() => setEditing(focused)}
                onOpen={openFocused}
                tagSuggestions={tagSuggestions}
                onTagsChange={(add, remove) =>
                  tagActions.applyTags([focused], add, remove)
                }
                editingDescription={describing}
                onEditDescription={describeFocused}
                onCancelDescription={() => setDescribingId(null)}
                onSaveDescription={saveDescription}
              />
            )}
          </Box>
        </>
      )}

      <AnnotationEditDialog
        annotation={editing}
        canAccept={Boolean(editing && writable.has(String(editing.projectId)))}
        onClose={() => setEditing(null)}
        // Stay on the edited annotation: accepting it is often next.
        onChanged={refresh}
      />

      <ConfirmBulkDeleteDialog
        open={confirmingDelete}
        count={selectedEditable.length}
        projectCount={
          new Set(selectedEditable.map((a) => String(a.projectId))).size
        }
        readOnlyCount={selected.size - selectedEditable.length}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={async () => {
          setConfirmingDelete(false);
          setDeleting(true);
          try {
            await handleBulkDelete();
          } finally {
            setDeleting(false);
          }
        }}
      />

      <RejectDialog
        open={rejecting !== null}
        count={rejecting?.annos.length ?? 0}
        busy={draftActions.busy}
        onClose={() => setRejecting(null)}
        onReject={async (rejection) => {
          if (!rejecting) return;
          const { annos, fromPanel, bulk } = rejecting;
          setRejecting(null);
          if (fromPanel) focus.moveOnAfterChange();
          await draftActions.reject(annos, rejection);
          if (bulk) setSelected(new Set());
        }}
      />

      <SpeedDial
        ariaLabel="Actions"
        icon={<SpeedDialIcon />}
        direction="left"
        open={speedDialOpen}
        onOpen={() => setSpeedDialOpen(true)}
        onClose={() => setSpeedDialOpen(false)}
        // In line with the pagination, which leaves it room on the right.
        FabProps={{ size: 'medium' }}
        sx={{ position: 'fixed', bottom: 18, right: 28, zIndex: 1300 }}
      >
        {speedDialActions.map((action) => (
          <SpeedDialAction
            key={action.name}
            icon={action.icon}
            onClick={action.onClick}
            slotProps={{ tooltip: { title: action.name } }}
          />
        ))}
      </SpeedDial>

      {openModalConfirmReopenProject && (
        <MMUModal
          openModal={openModalConfirmReopenProject}
          setOpenModal={setOpenModalConfirmReopenProject}
          width={400}
        >
          <ModalProjectAlreadyOpenByUser
            onConfirm={confirmForceOpen}
            onCancel={cancelForceOpen}
          />
        </MMUModal>
      )}
    </Box>
  );
}
