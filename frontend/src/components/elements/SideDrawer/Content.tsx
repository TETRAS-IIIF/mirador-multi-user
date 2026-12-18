import { Box } from '@mui/material';
import { AllProjects } from '../../../features/projects/components/AllProjects';
import { AllMedias } from '../../../features/media/component/AllMedias';
import { AllGroups } from '../../../features/user-group/components/AllGroups';
import { AllManifests } from '../../../features/manifest/component/AllManifests';
import { UserSettings } from '../../../features/user-setting/UserSettings';
import { ErrorBoundary } from '../ErrorBoundary.tsx';
import { MMUModal } from '../modal';
import { ConfirmDisconnect } from '../../../features/auth/components/confirmDisconect';
import { ProjectWorkspace } from './ProjectWorkspace';
import { User } from '../../../features/auth/types/types.ts';
import { UserGroup } from '../../../features/user-group/types/types.ts';
import { Manifest } from '../../../features/manifest/types/types.ts';
import { Media } from '../../../features/media/types/types.ts';
import { Project } from '../../../features/projects/types/types.ts';
import { Dispatch, SetStateAction } from 'react';
import { MENU_ELEMENT } from '../../../utils/utils.ts';
import { AdminPanel } from '../../../features/admin/components/AdminPanel.tsx';
import { AnnotationsContent } from '../../../features/annotations/components/AnnotationsContent.tsx';

interface ContentProps {
  HandleSetIsRunning: () => void;
  HandleSetUserProjects: (projects: any) => void;
  fetchGroups: () => void;
  fetchManifestForUser: () => void;
  fetchMediaForUser: () => void;
  groups: UserGroup[];
  handleDisconnectUser: () => void;
  handleSetMiradorState: (state: any) => void;
  manifests: Manifest[];
  medias: Media[];
  miradorState: any;
  miradorViewerRef: any;
  projectSelected: any;
  saveMiradorState: (state: any) => void;
  selectedContent: string;
  selectedProjectId: number | undefined;
  setMedias: Dispatch<SetStateAction<Media[]>>;
  showProjects: () => void;
  setSelectedProjectId: (id: number | undefined) => void;
  setShowSignOutModal: (show: boolean) => void;
  setViewer: (viewer: any) => void;
  showSignOutModal: boolean;
  user: User;
  userPersonalGroup: UserGroup;
  userProjects: Project[];
  viewer: any;
  fetchProjects: () => void;
}

export function Content({
  HandleSetIsRunning,
  HandleSetUserProjects,
  fetchGroups,
  fetchProjects,
  fetchManifestForUser,
  fetchMediaForUser,
  groups,
  handleDisconnectUser,
  handleSetMiradorState,
  manifests,
  medias,
  miradorState,
  miradorViewerRef,
  projectSelected,
  saveMiradorState,
  selectedContent,
  selectedProjectId,
  setMedias,
  setSelectedProjectId,
  showProjects,
  setShowSignOutModal,
  setViewer,
  showSignOutModal,
  user,
  userPersonalGroup,
  userProjects,
  viewer,
}: ContentProps) {
  // While a workspace is open (or being saved before it closes), it is the
  // only page shown.
  const showsPage = (content: string) =>
    Boolean(user?.id && !selectedProjectId && selectedContent === content);

  return (
    <Box
      component="main"
      sx={{
        flexGrow: 1,
        padding: 0,
        margin: 0,
        // This page fills the window and scrolls its own list, to keep its
        // filters and pagination in view.
        ...(showsPage(MENU_ELEMENT.ANNOTATION) && { height: '100%' }),
        // An open workspace takes the column's height, no more: Mirador
        // fills it and nothing scrolls.
        ...(selectedProjectId && {
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
        }),
      }}
    >
      <ErrorBoundary resetKey={`${selectedContent}/${selectedProjectId ?? ''}`}>
        {selectedProjectId && projectSelected && (
          <ProjectWorkspace
            HandleSetIsRunning={HandleSetIsRunning}
            handleSetMiradorState={handleSetMiradorState}
            miradorState={miradorState!}
            myRef={miradorViewerRef}
            projectSelected={projectSelected}
            saveMiradorState={saveMiradorState}
            setViewer={setViewer}
            user={user}
            viewer={viewer}
          />
        )}
        {showsPage(MENU_ELEMENT.ADMIN) && user._isAdmin && <AdminPanel />}
        {showsPage(MENU_ELEMENT.PROJECTS) && (
          <AllProjects
            handleSetMiradorState={handleSetMiradorState}
            selectedProjectId={selectedProjectId}
            setSelectedProjectId={setSelectedProjectId}
            setUserProjects={HandleSetUserProjects}
            user={user}
            userProjects={userProjects}
            fetchProjects={fetchProjects}
            fetchManifestForUser={fetchManifestForUser}
          />
        )}
        {showsPage(MENU_ELEMENT.MEDIA) && (
          <AllMedias
            fetchMediaForUser={fetchMediaForUser}
            medias={medias}
            setMedias={setMedias}
            user={user}
            userPersonalGroup={userPersonalGroup}
          />
        )}
        {showsPage(MENU_ELEMENT.GROUPS) && (
          <AllGroups fetchGroups={fetchGroups} groups={groups} user={user} />
        )}
        {showsPage(MENU_ELEMENT.MANIFEST) && (
          <AllManifests
            fetchManifestForUser={fetchManifestForUser}
            manifests={manifests}
            user={user}
            medias={medias}
            fetchMediaForUser={fetchMediaForUser}
            userPersonalGroup={userPersonalGroup}
          />
        )}
        {showsPage(MENU_ELEMENT.SETTING) && <UserSettings user={user} />}
        {showsPage(MENU_ELEMENT.ANNOTATION) && (
          <AnnotationsContent
            userProjects={userProjects}
            setSelectedProjectId={setSelectedProjectId}
            handleSetMiradorState={handleSetMiradorState}
            showProjects={showProjects}
          />
        )}
      </ErrorBoundary>
      {showSignOutModal && (
        <MMUModal
          openModal={showSignOutModal}
          setOpenModal={setShowSignOutModal}
          width={400}
        >
          <ConfirmDisconnect handleDisconnect={handleDisconnectUser} />
        </MMUModal>
      )}
    </Box>
  );
}
