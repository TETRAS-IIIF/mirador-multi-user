import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  SpeedDial,
  SpeedDialAction,
  SpeedDialIcon,
  Tab,
  Tabs,
} from '@mui/material';
import WorkIcon from '@mui/icons-material/Work';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';

import { Project } from '../../projects/types/types';
import IState from '../../mirador/interface/IState';
import { deleteAnnotation } from '../../mirador/api/annotationApi.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types';

import { useAnnotationSearch } from '../hooks/useAnnotationSearch';
import { isDraft, useDraftActions } from '../hooks/useDraftActions';
import { useFocusedAnnotation } from '../hooks/useFocusedAnnotation';
import { useReviewKeyboard } from '../hooks/useReviewKeyboard';
import { Annotation } from '../types';
import { setPendingAnnotation } from '../pendingAnnotation';
import { AnnotationDetailPanel } from './AnnotationDetailPanel';
import { AnnotationEditDialog } from './AnnotationEditDialog';
import { AssistantRunsView } from './AssistantRunsView';
import { BulkTagDialog } from './BulkTagDialog';
import { useTagActions } from '../hooks/useTagActions';
import { useOpenProject } from '../../projects/hooks/useOpenProject';
import { AnnotationFilters } from './AnnotationFilters';
import { BulkActionToolbar } from './BulkActionToolbar';
import { AnnotationTable } from './AnnotationTable';
import { MMUModal } from '../../../components/elements/modal';
import { ModalProjectAlreadyOpenByUser } from '../../projects/components/ModalProjectAlreadyOpenByUser';
import {
  downloadAnnotationsAsZip,
  getAnnotationCanvasId,
  getAnnotationId,
  toContent,
} from '../annotationUtils.ts';

interface AnnotationsContentProps {
  userProjects: Project[];
  setSelectedProjectId: (id: number) => void;
  handleSetMiradorState: (state: IState | undefined) => void;
}

export function AnnotationsContent({
  userProjects,
  setSelectedProjectId,
  handleSetMiradorState,
}: AnnotationsContentProps) {
  const navigate = useNavigate();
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
  const [confirmReject, setConfirmReject] = useState(false);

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

  const reviewing = search.filters.status === 'draft';
  const [runsOpen, setRunsOpen] = useState(false);
  const showReview = (review: boolean) => {
    setRunsOpen(false);
    search.setFilters({ status: review ? 'draft' : '' });
    // Oldest drafts first: review in the order the assistant wrote them.
    search.setSort('date', review ? 'asc' : 'desc');
  };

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

  const handleBulkDelete = async () => {
    const selectedAnnotations = annotations.filter((a, i) =>
      selected.has(getAnnotationId(a, i)),
    );

    for (const anno of selectedAnnotations) {
      const project = userProjects.find((p) => p.id === anno.projectId);

      if (!project) {
        toast.error(t('annotations.errors.projectNotFound'));
        continue;
      }

      if (
        project.rights !== ITEM_RIGHTS.ADMIN &&
        project.rights !== ITEM_RIGHTS.EDITOR
      ) {
        toast.error(
          t('annotations.errors.noPermission', { projectName: project.title }),
        );
        continue;
      }

      try {
        if (!anno.id) {
          toast.error(t('annotations.errors.noAnnotationPageId'));
          continue;
        }

        // Deletes this annotation only, not the whole canvas page.
        await deleteAnnotation(Number(anno.projectId), String(anno.id));
      } catch (error) {
        toast.error(t('annotations.errors.deleteFailed'));
        console.error(error);
      }
    }

    setSelected(new Set());
    await refresh();
  };

  const selectedEditable = useMemo(
    () =>
      annotations.filter(
        (a, i) =>
          selected.has(getAnnotationId(a, i)) &&
          writable.has(String(a.projectId)),
      ),
    [annotations, selected, writable],
  );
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

  const acceptFocused = async () => {
    if (!focused || !focusedCanEdit || !isDraft(focused)) return;
    focus.moveOnAfterChange();
    await draftActions.accept([focused]);
  };
  const rejectFocused = async () => {
    if (!focused || !focusedCanEdit || !isDraft(focused)) return;
    focus.moveOnAfterChange();
    await draftActions.reject([focused]);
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
    Boolean(focused) && !runsOpen && !editing && !draftActions.busy,
    {
      next: focus.next,
      previous: focus.previous,
      accept: acceptFocused,
      reject: rejectFocused,
      edit: () => focused && focusedCanEdit && setEditing(focused),
      open: openFocused,
      toggleSelect: () => focus.focusedId && toggleSelect(focus.focusedId),
      close: focus.close,
    },
  );

  const speedDialActions = [
    {
      icon: <WorkIcon />,
      name: t('annotations.chooseProject'),
      onClick: () => navigate('/projects'),
    },
  ];

  return (
    <Box
      sx={{
        width: '100%',
        flexGrow: 1,
        minWidth: 0,
        p: 2,
        boxSizing: 'border-box',
        overflowX: 'hidden',
      }}
    >
      <Box
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 10,
          bgcolor: 'background.default',
          pb: 1,
        }}
      >
        <Tabs
          value={runsOpen ? 'runs' : reviewing ? 'review' : 'all'}
          onChange={(_, value) =>
            value === 'runs'
              ? setRunsOpen(true)
              : showReview(value === 'review')
          }
          sx={{ mb: 1 }}
        >
          <Tab value="all" label={t('annotations.review.allTab')} />
          <Tab
            value="review"
            data-testid="review-tab"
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
          <AnnotationFilters
            filters={search.filters}
            onChange={search.setFilters}
            activeFilterCount={search.activeFilterCount}
            onResetFilters={search.resetFilters}
            facets={search.facets}
            userProjects={userProjects}
          />
        )}
      </Box>

      {runsOpen && (
        <AssistantRunsView
          userProjects={userProjects}
          onChanged={refresh}
          onReview={(run) => {
            setRunsOpen(false);
            search.setFilters({
              status: 'draft',
              batchIds: [String(run.id)],
              projectIds: [],
            });
            search.setSort('date', 'asc');
          }}
        />
      )}
      {!runsOpen && (
        <>
          <BulkActionToolbar
            selectedCount={selected.size}
            draftCount={selectedDrafts.length}
            busy={draftActions.busy}
            onDownload={handleBulkDownload}
            onDelete={handleBulkDelete}
            onAccept={async () => {
              await draftActions.accept(selectedDrafts);
              setSelected(new Set());
            }}
            onReject={() => setConfirmReject(true)}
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

          <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start' }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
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
                onReject={(anno) => draftActions.reject([anno])}
                actionsDisabled={draftActions.busy}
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
                busy={draftActions.busy || tagActions.busy}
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

      <Dialog open={confirmReject} onClose={() => setConfirmReject(false)}>
        <DialogTitle>
          {t('annotations.review.rejectConfirmTitle', {
            count: selectedDrafts.length,
          })}
        </DialogTitle>
        <DialogContent>
          {t('annotations.review.rejectConfirmText')}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmReject(false)}>
            {t('annotations.cancel')}
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={async () => {
              setConfirmReject(false);
              await draftActions.reject(selectedDrafts);
              setSelected(new Set());
            }}
          >
            {t('annotations.review.rejectCount', {
              count: selectedDrafts.length,
            })}
          </Button>
        </DialogActions>
      </Dialog>

      <SpeedDial
        ariaLabel="Actions"
        icon={<SpeedDialIcon />}
        direction="left"
        open={speedDialOpen}
        onOpen={() => setSpeedDialOpen(true)}
        onClose={() => setSpeedDialOpen(false)}
        sx={{ position: 'fixed', bottom: 32, right: 32, zIndex: 1300 }}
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
