import { useCallback, useEffect, useMemo, useState } from 'react';
import { Box, SpeedDial, SpeedDialAction, SpeedDialIcon } from '@mui/material';
import WorkIcon from '@mui/icons-material/Work';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';

import { Project } from '../../projects/types/types';
import IState from '../../mirador/interface/IState';
import { deleteAnnotation } from '../../mirador/api/annotationApi.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types';

import { useAnnotationSearch } from '../hooks/useAnnotationSearch';
import { useOpenProject } from '../../projects/hooks/useOpenProject';
import { AnnotationFilters } from './AnnotationFilters';
import { BulkActionToolbar } from './BulkActionToolbar';
import { AnnotationTable } from './AnnotationTable';
import { MMUModal } from '../../../components/elements/modal';
import { ModalProjectAlreadyOpenByUser } from '../../projects/components/ModalProjectAlreadyOpenByUser';
import {
  downloadAnnotationsAsZip,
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
    (projectId: string | number, canvasId?: string) => {
      const project = userProjects.find(
        (p) => String(p.id) === String(projectId),
      );
      if (!project) {
        toast.error(t('annotations.errors.projectNotFound'));
        return;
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

  const handleBulkDownload = async () => {
    const selectedAnnotations = annotations.filter((a, i) =>
      selected.has(getAnnotationId(a, i)),
    );
    await downloadAnnotationsAsZip(selectedAnnotations.map(toContent));
  };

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
        <AnnotationFilters
          filters={search.filters}
          onChange={search.setFilters}
          activeFilterCount={search.activeFilterCount}
          onResetFilters={search.resetFilters}
          facets={search.facets}
          userProjects={userProjects}
        />
      </Box>

      <BulkActionToolbar
        selectedCount={selected.size}
        onDownload={handleBulkDownload}
        onDelete={handleBulkDelete}
      />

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
        onChanged={refresh}
      />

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
