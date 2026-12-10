import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { toastError } from '../../../utils/toastError.tsx';
import { useTranslation } from 'react-i18next';

import { Project } from '../types/types';
import IState from '../../mirador/interface/IState';
import { isProjectLocked } from '../api/Project/isProjectLocked';
import { handleLock } from '../api/Project/handleLock';
import { getUserNameWithId } from '../../auth/api/getUserNameWithId';
import { getSettingValue, SettingKeys } from '../../../utils/utils.ts';
import { useAdminSettings } from '../../../utils/customHooks/useAdminSettings.ts';

const SELF_LOCK = -1;

/**
 * What `openProject` did: opened the workspace, refused (locked by someone
 * else, or an error), or asked the user to confirm reopening it.
 */
export type OpenProjectResult = 'opened' | 'refused' | 'confirm';

interface UseOpenProjectParams {
  setSelectedProjectId: (id: number) => void;
  handleSetMiradorState: (state: IState | undefined) => void;
}

const applyTargetCanvas = (
  miradorState: IState | undefined,
  targetCanvasId?: string,
): IState | undefined => {
  if (!targetCanvasId || !miradorState?.windows) return miradorState;

  const windows = { ...miradorState.windows };
  const firstWindowId = Object.keys(windows)[0];
  if (!firstWindowId) return miradorState;

  windows[firstWindowId] = {
    ...windows[firstWindowId],
    canvasId: targetCanvasId,
  };
  return { ...miradorState, windows };
};

export const useOpenProject = ({
  setSelectedProjectId,
  handleSetMiradorState,
}: UseOpenProjectParams) => {
  const { t } = useTranslation();

  const { data: settings } = useAdminSettings();
  const projectLock =
    getSettingValue(SettingKeys.DISABLE_PROJECT_LOCK, settings) === 'false';

  const [openModalConfirmReopenProject, setOpenModalConfirmReopenProject] =
    useState(false);
  const [pendingProject, setPendingProject] = useState<Project | null>(null);
  const [pendingMiradorState, setPendingMiradorState] = useState<
    IState | undefined
  >(undefined);
  const [pendingTargetCanvasId, setPendingTargetCanvasId] = useState<
    string | undefined
  >(undefined);

  const openProject = useCallback(
    async (
      project: Project,
      miradorState?: IState,
      forced: boolean = !projectLock,
      targetCanvasId?: string,
    ): Promise<OpenProjectResult> => {
      try {
        if (!forced) {
          const lockStatus = await isProjectLocked(project.id);

          // Locked by someone else
          if (typeof lockStatus === 'number' && lockStatus !== SELF_LOCK) {
            const userName = await getUserNameWithId(lockStatus);
            toast.error(t('errorProjectAlreadyOpen') + userName);
            return 'refused';
          }

          // Locked by current user → ask for confirmation
          if (lockStatus === SELF_LOCK) {
            setPendingProject(project);
            setPendingMiradorState(miradorState);
            setPendingTargetCanvasId(targetCanvasId);
            setOpenModalConfirmReopenProject(true);
            return 'confirm';
          }
        }

        await handleLock({ projectId: project.id, lock: true });
      } catch (error) {
        console.error(error);
        toastError(t, { what: t('projectOpenFailed'), error });
        return 'refused';
      }

      const stateToLoad = applyTargetCanvas(miradorState, targetCanvasId);
      setSelectedProjectId(project.id);
      handleSetMiradorState(stateToLoad);
      return 'opened';
    },
    [setSelectedProjectId, handleSetMiradorState, t, projectLock],
  );

  const confirmForceOpen = useCallback(async (): Promise<
    OpenProjectResult | undefined
  > => {
    if (!pendingProject) return undefined;
    const result = await openProject(
      pendingProject,
      pendingMiradorState,
      true,
      pendingTargetCanvasId,
    );
    setOpenModalConfirmReopenProject(false);
    setPendingProject(null);
    setPendingMiradorState(undefined);
    setPendingTargetCanvasId(undefined);
    return result;
  }, [pendingProject, pendingMiradorState, pendingTargetCanvasId, openProject]);

  const cancelForceOpen = useCallback(() => {
    setOpenModalConfirmReopenProject(false);
    setPendingProject(null);
    setPendingMiradorState(undefined);
    setPendingTargetCanvasId(undefined);
  }, []);

  return {
    openProject,
    openModalConfirmReopenProject,
    setOpenModalConfirmReopenProject,
    confirmForceOpen,
    cancelForceOpen,
  };
};
