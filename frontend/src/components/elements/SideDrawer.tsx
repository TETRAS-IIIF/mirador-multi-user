import {
  Dispatch,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { updateProject } from '../../features/projects/api/Project/updateProject.ts';
import {
  CreateProjectDto,
  Project,
} from '../../features/projects/types/types.ts';
import IState from '../../features/mirador/interface/IState.ts';
import { getUserAllProjects } from '../../features/projects/api/Project/getUserAllProjects.ts';
import { createProject } from '../../features/projects/api/Project/createProject.ts';
import { User } from '../../features/auth/types/types.ts';
import { Media } from '../../features/media/types/types.ts';
import { getUserPersonalGroup } from '../../features/projects/api/group/getUserPersonalGroup.ts';
import { UserGroup } from '../../features/user-group/types/types.ts';
import { ITEM_RIGHTS, USER_GROUP_TYPES } from '../../utils/mmu_types.ts';
import { getAllUserGroups } from '../../features/user-group/api/getAllUserGroups.ts';
import { handleLock } from '../../features/projects/api/Project/handleLock.ts';
import { useTranslation } from 'react-i18next';
import { loadLanguage } from '../../features/translation/i18n.ts';
import { Content } from './SideDrawer/Content';
import { MMUDrawer } from './SideDrawer/MMUDrawer';
import { getUserMedias } from '../../features/media/api/getUserMedias.ts';
import { Box } from '@mui/material';
import { Manifest } from '../../features/manifest/types/types';
import { MENU_ELEMENT } from '../../utils/utils.ts';
import { generateSnapshot } from '../../features/projects/api/snapshot/generateProjectSnapShot.ts';
import toast from 'react-hot-toast';
import { errorStatus } from '../../utils/errorMessage.ts';
import { toastError } from '../../utils/toastError.tsx';
import dayjs from 'dayjs';
import { getUserManifests } from '../../features/manifest/api/getUserGroupManifests.ts';
import { isAssistantEnabled } from '../../features/assistant/api.ts';
import { hasStashedManifestProposal } from '../../features/assistant/manifestProposal.ts';
import { AppSideBar } from './RightSideBar/AppSideBar.tsx';
import {
  menuOfPage,
  pageOfMenu,
} from '../../features/assistant/pageContext.ts';
import { registerNavigator } from '../../features/assistant/uiBridge.ts';
import {
  useAutosave,
  useProjectSaveStatus,
} from '../../features/projects/hooks/useProjectSaveStatus.ts';
import { useUnsavedChangesGuard } from '../../utils/customHooks/useUnsavedChangesGuard.tsx';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  currentAppRoute,
  HOME_PATH,
  parseAppPath,
  pathOfMenu,
  projectPath,
} from '../../routes/appPaths.ts';
import { useProjectFromUrl } from '../../features/projects/hooks/useProjectFromUrl.tsx';
import { TopBarSearch } from '../../features/commandPalette/TopBarSearch.tsx';
import { ShortcutHelp } from '../../features/commandPalette/ShortcutHelp.tsx';
import { ShortcutHint } from '../../features/commandPalette/ShortcutHint.tsx';
import { parseAnnotationSearch } from '../../features/annotations/annotationSearchUrl.ts';
import { useProjectReviewRoute } from '../../features/assistant/useProjectReviewRoute.ts';
import { useAnnotationFromUrl } from '../../features/annotations/hooks/useAnnotationFromUrl.ts';

interface ISideDrawerProps {
  handleDisconnect: () => void;
  selectedProjectId?: number;
  setSelectedProjectId: (id?: number) => void;
  setViewer: Dispatch<any>;
  user: User;
  viewer: any;
}

interface MiradorViewerHandle {
  saveProject: () => void;
  setViewer: () => IState;
}

export const SideDrawer = ({
  user,
  handleDisconnect,
  selectedProjectId,
  setSelectedProjectId: setOpenProjectId,
  setViewer,
  viewer,
}: ISideDrawerProps) => {
  // The URL says which view is shown (see `routes/appPaths.ts`).
  const location = useLocation();
  const navigate = useNavigate();
  const route = currentAppRoute(location.pathname);
  const selectedContent = route.content;
  const routeProjectId = route.projectId;
  const searchParams = useMemo(
    () => new URLSearchParams(location.search),
    [location.search],
  );
  const routeCanvasId = searchParams.get('canvas') ?? undefined;
  const routeAnnotationId = searchParams.get('annotation') ?? undefined;

  // A URL that shows no view (or the admin page for a non-admin) goes home.
  const isValidRoute =
    parseAppPath(location.pathname) !== null &&
    (selectedContent !== MENU_ELEMENT.ADMIN || Boolean(user._isAdmin));
  useEffect(() => {
    if (!isValidRoute) navigate(HOME_PATH, { replace: true });
  }, [isValidRoute, navigate]);

  // Opens on the Manifests page when a project's assistant handed over a
  // manifest proposal ("Review and create", in a new tab, at an old address).
  useEffect(() => {
    if (
      isAssistantEnabled() &&
      hasStashedManifestProposal() &&
      location.pathname === HOME_PATH
    ) {
      navigate(pathOfMenu(MENU_ELEMENT.MANIFEST), { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only where the app opens
  }, []);

  const pathnameRef = useRef(location.pathname);
  pathnameRef.current = location.pathname;
  const goTo = useCallback(
    (path: string) => {
      if (pathnameRef.current !== path) navigate(path);
    },
    [navigate],
  );

  // The open project's review queue (`?review=1&batch=…`).
  const [routeReview, setRouteReview] = useProjectReviewRoute(routeProjectId);

  // A workspace was opened (after its lock check): its URL follows.
  const setSelectedProjectId = useCallback(
    (id?: number) => {
      setOpenProjectId(id);
      if (id !== undefined) goTo(projectPath(id));
    },
    [goTo, setOpenProjectId],
  );

  const [userProjects, setUserProjects] = useState<Project[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [showSignOutModal, setShowSignOutModal] = useState(false);
  const [miradorState, setMiradorState] = useState<IState | undefined>();

  const [userPersonalGroup, setUserPersonalGroup] = useState<UserGroup | null>(
    null,
  );
  const [medias, setMedias] = useState<Media[]>([]);

  const [groups, setGroups] = useState<UserGroup[]>([]);
  const [isMiradorRunning, setIsMiradorRunning] = useState(false);

  const miradorViewerRef = useRef<MiradorViewerHandle>(null);

  const { t, i18n } = useTranslation();

  const isWorkspaceOpen = Boolean(selectedProjectId && viewer?.store);
  // Readers can't save the workspace (the backend refuses it): no autosave,
  // no unsaved-changes prompt, a "Read only" status instead.
  const isReadOnly =
    userProjects.find((project) => project.id === selectedProjectId)?.rights ===
    ITEM_RIGHTS.READER;
  const canSave = isWorkspaceOpen && !isReadOnly;
  const saveStatus = useProjectSaveStatus(canSave ? viewer.store : undefined);
  const { beginSave, endSave } = saveStatus;
  const saveFailedRef = useRef(false);
  // The browser asks before leaving while changes are not saved. Going to
  // another view in the app saves the workspace instead of asking.
  useUnsavedChangesGuard(canSave && saveStatus.status !== 'saved', {
    blockNavigation: false,
  });

  useEffect(() => {
    fetchUserPersonalGroup();
    loadPreferredLanguage();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, [user]);

  const HandleSetIsRunning = () => {
    setIsMiradorRunning(!isMiradorRunning);
  };

  const loadPreferredLanguage = async () => {
    await loadLanguage(user.preferredLanguage);
  };

  const handleSaveProject = useCallback(
    (newProject: Project) => {
      return setUserProjects([newProject, ...userProjects]);
    },
    [setUserProjects, userProjects],
  );

  // A menu click: the URL changes, and the workspace (if open) is saved and
  // closed when it does (below), as for back/forward.
  const handleChangeContent = (content: string) => {
    goTo(pathOfMenu(content));
  };

  // The assistant's navigation: the same as a click in the menu.
  const handleChangeContentRef = useRef(handleChangeContent);
  handleChangeContentRef.current = handleChangeContent;
  useEffect(
    () =>
      registerNavigator({
        goToPage: (page) => {
          handleChangeContentRef.current(menuOfPage(page));
        },
        currentPage: () =>
          selectedProjectId ? 'project' : pageOfMenu(selectedContent),
      }),
    [selectedContent, selectedProjectId],
  );

  const HandleSetUserProjects = (userProjects: Project[]) => {
    const uniqueProjects = Array.from(
      new Set(userProjects.map((project: Project) => project.id)),
    ).map((id) => {
      return userProjects.find((project: Project) => project.id === id);
    }) as Project[];

    const compareByCreatedAtDesc = (a: Project, b: Project) =>
      b.created_at!.toDate().getTime() - a.created_at!.toDate().getTime();

    const sortedProjects = uniqueProjects.sort(compareByCreatedAtDesc);

    setUserProjects(sortedProjects);
  };

  const handleSetMiradorState = (state: IState | undefined) => {
    setMiradorState(state);
  };

  const fetchUserPersonalGroup = async () => {
    try {
      const personalGroup = await getUserPersonalGroup(user.id);
      setUserPersonalGroup(personalGroup);
    } catch (error) {
      console.error(error);
    }
  };

  const [manifests, setManifests] = useState<Manifest[]>([]);

  const getManifestFromUrl = async (manifestUrl: string) => {
    try {
      const response = await fetch(manifestUrl);

      if (!response.ok) {
        return null;
      }

      const contentType = response.headers.get('content-type') || '';
      if (
        !contentType.includes('application/json') &&
        !contentType.includes('application/ld+json')
      ) {
        return null;
      }

      return await response.json();
    } catch {
      return null;
    }
  };

  const fetchManifestForUser = async () => {
    const allManifests = await getUserManifests();

    const updatedManifests = await Promise.all(
      allManifests.map(async (manifest: Manifest) => {
        const manifestJson = await getManifestFromUrl(manifest.path);
        return { ...manifest, json: manifestJson };
      }),
    );

    setManifests(updatedManifests);
  };

  const fetchGroups = async () => {
    let groups = await getAllUserGroups(user.id);
    groups = groups.filter(
      (group: UserGroup) => group.type == USER_GROUP_TYPES.MULTI_USER,
    );
    setGroups(groups);
  };

  const saveMiradorState = useCallback(async () => {
    const miradorViewer = miradorViewerRef.current?.setViewer();
    if (selectedProjectId) {
      const currentProject = userProjects.find(
        (projectUser) => projectUser.id == selectedProjectId,
      );
      if (!currentProject || !miradorViewer) return;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { rights, share, shared, ...projectWithoutRights } = {
        ...currentProject,
        userWorkspace: miradorViewer,
      };
      beginSave(miradorViewer);
      let updatedResponse;
      try {
        updatedResponse = await updateProject({
          project: projectWithoutRights,
        });
      } catch (error) {
        console.error(error);
      }
      endSave(Boolean(updatedResponse));
      if (updatedResponse) {
        saveFailedRef.current = false;
        setUserProjects((projects) =>
          projects.map((project) =>
            project.id === currentProject.id
              ? { ...project, userWorkspace: miradorViewer }
              : project,
          ),
        );
      } else if (!saveFailedRef.current) {
        // Once per failure streak: the status line keeps showing it.
        saveFailedRef.current = true;
        toast.error(
          <div style={{ wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>
            {t('projectSavedFailed', {
              projectTitle: currentProject.title,
            })}
          </div>,
        );
      }
    } else {
      const project: CreateProjectDto = {
        title: t('defaultProjectTitle'),
        ownerId: user.id,
        userWorkspace: miradorViewer!,
        metadata: {},
      };
      let r;
      try {
        r = await createProject(project);
      } catch (error) {
        toastError(t, { what: t('projectCreateFailed'), error });
        return;
      }
      if (r) {
        setSelectedProjectId(r.id);
        handleSaveProject({
          ...r,
          ...project,
          userWorkspace: miradorViewer!,
          id: r.id,
        });
      }
    }
  }, [
    beginSave,
    endSave,
    handleSaveProject,
    selectedProjectId,
    setSelectedProjectId,
    t,
    user,
    userProjects,
  ]);

  const handleGenerateSnapshot = async (projectId: number) => {
    const generated_at = dayjs(Date.now())
      .locale(i18n.language)
      .format('LLLL')
      .toString();

    try {
      await generateSnapshot({
        title: `Snapshot ${generated_at}`,
        projectId: projectId,
      });
    } catch (error) {
      if (errorStatus(error) === 400) {
        // The project has no saved workspace yet.
        toast.error(t('Error_generate_snapshot'));
      } else if (errorStatus(error) === 413) {
        // Over SNAPSHOT_MAX_SIZE_MB: retrying would fail the same way.
        toast.error(t('snapshotPublic_tooLarge'));
      } else {
        toastError(t, {
          what: t('snapshotCreateFailed'),
          error,
          retry: () => handleGenerateSnapshot(projectId),
        });
      }
      return;
    }

    fetchProjects();
    toast.success(t('snapshot_success'));
  };

  const saveProject = async (redirect?: boolean) => {
    if (isReadOnly) return;
    try {
      await handleLock({
        projectId: selectedProjectId!,
        lock: redirect !== true,
      });
    } catch (error) {
      console.error(error);
    }
    await saveMiradorState();
  };

  useAutosave(() => saveProject(), canSave);

  // `?annotation=<id>`: once the project is open, show that annotation.
  useAnnotationFromUrl({
    annotationId: routeAnnotationId,
    routeProjectId,
    openProjectId: selectedProjectId,
    viewer,
  });

  // The URL left the open workspace (menu click, back/forward, another
  // project): save it, release its lock, then close it. Only a change of the
  // URL counts: just after a project opens, its URL may not be there yet.
  const saveProjectRef = useRef(saveProject);
  saveProjectRef.current = saveProject;
  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;
  const previousRouteProjectIdRef = useRef(routeProjectId);
  const closingRef = useRef(false);
  useEffect(() => {
    if (previousRouteProjectIdRef.current === routeProjectId) return;
    previousRouteProjectIdRef.current = routeProjectId;
    const openId = selectedProjectIdRef.current;
    if (openId === undefined || openId === routeProjectId) return;
    if (closingRef.current) return;
    closingRef.current = true;
    void (async () => {
      try {
        await saveProjectRef.current(true);
      } finally {
        closingRef.current = false;
        // If the URL came back to it meanwhile, it reopens from the URL.
        setOpenProjectId(undefined);
      }
    })();
  }, [routeProjectId, setOpenProjectId]);

  const handleDisconnectUser = () => {
    handleDisconnect();
    setShowSignOutModal(false);
  };

  const fetchProjects = useCallback(async () => {
    try {
      const projects = await getUserAllProjects(user.id);

      const rightsOrder = [
        ITEM_RIGHTS.READER,
        ITEM_RIGHTS.EDITOR,
        ITEM_RIGHTS.ADMIN,
      ];
      const uniqueProjects = Array.from(
        new Set(projects.map((project: Project) => project.id)),
      ).map((id) => {
        const allMatchingProjects = projects.filter(
          (project: Project) => project.id === id,
        );

        const highestRightsProject = allMatchingProjects.reduce(
          (prev: { rights: ITEM_RIGHTS }, curr: { rights: ITEM_RIGHTS }) => {
            const prevRightsIndex = prev.rights
              ? rightsOrder.indexOf(prev.rights)
              : -1;
            const currRightsIndex = curr.rights
              ? rightsOrder.indexOf(curr.rights)
              : -1;
            return currRightsIndex > prevRightsIndex ? curr : prev;
          },
        );

        allMatchingProjects.forEach((project: Project) => {
          if (project.share && !highestRightsProject.share) {
            highestRightsProject.share = project.share;
          }
        });

        return highestRightsProject;
      });
      setUserProjects(uniqueProjects);
    } catch (error) {
      console.error(t('errorFetchProject'), error);
      // One toast, replaced on each failure: the list may load in a loop.
      toastError(t, {
        what: t('projectsLoadFailed'),
        error,
        id: 'projects-load-failed',
        retry: () => fetchProjectsRef.current(),
      });
    }
    setProjectsLoaded(true);
  }, [t, user.id]);
  const fetchProjectsRef = useRef(fetchProjects);
  useEffect(() => {
    fetchProjectsRef.current = fetchProjects;
  }, [fetchProjects]);

  const fetchMediaForUser = async () => {
    const allMedias = await getUserMedias();
    setMedias(allMedias);
  };

  const initializedWorkspace = async () => {
    await fetchUserPersonalGroup();
    await fetchGroups();
    await fetchProjects();
    await fetchMediaForUser();
    await fetchManifestForUser();
  };

  useEffect(() => {
    initializedWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-runs only when the listed values change; the functions it calls are recreated on every render
  }, [selectedProjectId]);

  const { confirmModal: confirmReopenModal } = useProjectFromUrl({
    routeProjectId,
    routeCanvasId,
    selectedProjectId,
    userProjects,
    projectsLoaded,
    setSelectedProjectId,
    handleSetMiradorState,
  });

  const projectSelected = useMemo(() => {
    if (userProjects && selectedProjectId) {
      const foundProject = userProjects.find(
        (userProject) => userProject.id === selectedProjectId,
      );
      return foundProject ? foundProject : null;
    }
    return null;
  }, [userProjects, selectedProjectId]);

  return (
    <Box
      sx={{
        display: 'flex',
        height: '100vh',
        width: '100vw',
        overflow: 'hidden',
      }}
    >
      <MMUDrawer
        selectedContent={selectedContent}
        handleChangeContent={handleChangeContent}
        projectSelected={projectSelected}
        saveProject={saveProject}
        saveStatus={isReadOnly ? 'readOnly' : saveStatus.status}
        lastSavedAt={saveStatus.lastSavedAt}
        setShowSignOutModal={setShowSignOutModal}
        user={user}
        handleGenerateSnapshot={handleGenerateSnapshot}
        renderSearch={(compact) => (
          <TopBarSearch
            user={user}
            projects={userProjects}
            manifests={manifests}
            medias={medias}
            projectOpen={Boolean(selectedProjectId)}
            projectId={selectedProjectId}
            goTo={goTo}
            compact={compact}
          />
        )}
      />
      {/*
        The page column. Its transform makes elements fixed inside it (the
        pages' floating buttons) sit against the column, not the window:
        clear of the right side bar.
        It doesn't scroll itself, so they stay pinned while the page scrolls.
      */}
      <Box
        id="mmu-page-column"
        data-testid="page-column"
        sx={{
          flex: 1,
          height: '100vh',
          minWidth: 0,
          position: 'relative',
          transform: 'translateZ(0)',
          // What sticks out of the column (half-hidden toggles) stays hidden,
          // as it did at the window's edge.
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <ShortcutHint
          userId={user.id}
          workspaceOpen={
            selectedContent === MENU_ELEMENT.PROJECTS &&
            Boolean(projectSelected)
          }
          annotationsPage={selectedContent === MENU_ELEMENT.ANNOTATION}
          reviewQueue={
            selectedContent === MENU_ELEMENT.ANNOTATION &&
            parseAnnotationSearch(searchParams).tab === 'review'
          }
        />
        <Box
          sx={{
            overflowY: 'auto',
            flex: 1,
            minHeight: 0,
            // A column, so an open workspace can take exactly its height.
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <Content
            setMedias={setMedias}
            showProjects={() => handleChangeContent(MENU_ELEMENT.PROJECTS)}
            HandleSetIsRunning={HandleSetIsRunning}
            HandleSetUserProjects={HandleSetUserProjects}
            fetchGroups={fetchGroups}
            fetchManifestForUser={fetchManifestForUser}
            fetchMediaForUser={fetchMediaForUser}
            groups={groups}
            handleDisconnectUser={handleDisconnectUser}
            handleSetMiradorState={handleSetMiradorState}
            manifests={manifests}
            medias={medias}
            miradorState={miradorState}
            miradorViewerRef={miradorViewerRef}
            projectSelected={projectSelected}
            saveMiradorState={saveMiradorState}
            selectedContent={selectedContent}
            selectedProjectId={selectedProjectId}
            setSelectedProjectId={setSelectedProjectId}
            setShowSignOutModal={setShowSignOutModal}
            setViewer={setViewer}
            showSignOutModal={showSignOutModal}
            user={user}
            userPersonalGroup={userPersonalGroup!}
            userProjects={userProjects}
            viewer={viewer}
            fetchProjects={fetchProjects}
          />
        </Box>
      </Box>
      <AppSideBar
        user={user}
        userPersonalGroup={userPersonalGroup}
        medias={medias}
        manifests={manifests}
        fetchMediaForUser={fetchMediaForUser}
        fetchManifestForUser={fetchManifestForUser}
        projectId={projectSelected?.id}
        projectTitle={projectSelected?.title}
        page={pageOfMenu(selectedContent)}
        viewer={viewer}
        projectReview={
          projectSelected && projectSelected.id === routeProjectId
            ? routeReview
            : null
        }
        onProjectReviewChange={setRouteReview}
      />
      {confirmReopenModal}
      <ShortcutHelp />
    </Box>
  );
};
