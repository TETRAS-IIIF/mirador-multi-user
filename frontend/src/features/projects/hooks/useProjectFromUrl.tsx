import { ReactNode, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';

import { Project } from '../types/types';
import IState from '../../mirador/interface/IState';
import { OpenProjectResult, useOpenProject } from './useOpenProject';
import { MMUModal } from '../../../components/elements/modal';
import { ModalProjectAlreadyOpenByUser } from '../components/ModalProjectAlreadyOpenByUser.tsx';
import { HOME_PATH } from '../../../routes/appPaths.ts';
import { useAdminSettings } from '../../../utils/customHooks/useAdminSettings.ts';

interface UseProjectFromUrlParams {
  /** The project in the URL (`/app/projects/:projectId`). */
  routeProjectId?: number;
  /** The canvas asked for in the URL (`?canvas=`). */
  routeCanvasId?: string;
  /** The project whose workspace is open. */
  selectedProjectId?: number;
  userProjects: Project[];
  /** False until the user's projects have been fetched once. */
  projectsLoaded: boolean;
  setSelectedProjectId: (id: number) => void;
  handleSetMiradorState: (state: IState | undefined) => void;
}

/**
 * Opens the project named in the URL (a link, a reload, back/forward) through
 * the same lock check as the projects list. When it can't be opened (no
 * access, locked by someone else, reopening declined), goes back to the list.
 * Render `confirmModal`: it asks before reopening a project the user already
 * has open elsewhere.
 */
export const useProjectFromUrl = ({
  routeProjectId,
  routeCanvasId,
  selectedProjectId,
  userProjects,
  projectsLoaded,
  setSelectedProjectId,
  handleSetMiradorState,
}: UseProjectFromUrlParams): { confirmModal: ReactNode } => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const {
    openProject,
    openModalConfirmReopenProject,
    confirmForceOpen,
    cancelForceOpen,
  } = useOpenProject({ setSelectedProjectId, handleSetMiradorState });
  // Whether projects are locked is a setting: wait for it.
  const { isPending: settingsPending } = useAdminSettings();

  const backToList = useCallback(
    () => navigate(HOME_PATH, { replace: true }),
    [navigate],
  );
  const backToListUnlessOpened = useCallback(
    (result: OpenProjectResult | undefined) => {
      if (result === 'refused') backToList();
    },
    [backToList],
  );

  // The project of the URL already tried: tried once per visit of its URL.
  const attemptedRef = useRef<number | undefined>(undefined);

  // A new visit of a project URL (even of the same project) tries again.
  useEffect(() => {
    attemptedRef.current = undefined;
  }, [routeProjectId]);

  useEffect(() => {
    if (routeProjectId === undefined) return;
    // A workspace is open: this one, or one being saved and closed first.
    if (selectedProjectId !== undefined) return;
    if (settingsPending || !projectsLoaded) return;
    if (attemptedRef.current === routeProjectId) return;
    attemptedRef.current = routeProjectId;

    const project = userProjects.find(({ id }) => id === routeProjectId);
    if (!project) {
      toast.error(t('projectNotAvailable'));
      backToList();
      return;
    }
    void openProject(
      project,
      project.userWorkspace,
      undefined,
      routeCanvasId,
    ).then(backToListUnlessOpened);
  }, [
    routeProjectId,
    routeCanvasId,
    selectedProjectId,
    settingsPending,
    projectsLoaded,
    userProjects,
    openProject,
    backToList,
    backToListUnlessOpened,
    t,
  ]);

  const decline = () => {
    cancelForceOpen();
    backToList();
  };

  const confirmModal = openModalConfirmReopenProject ? (
    <MMUModal
      openModal={openModalConfirmReopenProject}
      setOpenModal={(open) => {
        if (!open) decline();
      }}
      width={400}
    >
      <ModalProjectAlreadyOpenByUser
        onConfirm={() => confirmForceOpen().then(backToListUnlessOpened)}
        onCancel={decline}
      />
    </MMUModal>
  ) : null;

  return { confirmModal };
};
