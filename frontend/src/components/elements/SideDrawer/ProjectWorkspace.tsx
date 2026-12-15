import { Box, Grid } from '@mui/material';
import MiradorViewer from '../../../features/mirador/Mirador';
import { User } from '../../../features/auth/types/types.ts';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import { ProjectLinkBanner } from '../../../features/link-check/components/ProjectLinkBanner.tsx';

interface ProjectWorkspaceProps {
  HandleSetIsRunning: () => void;
  handleSetMiradorState: (state: any) => void;
  miradorState: any;
  myRef: any;
  projectSelected: any;
  saveMiradorState: (state: any) => void;
  user: User;
  viewer: any;
  setViewer: (viewer: any) => void;
}

export function ProjectWorkspace({
  HandleSetIsRunning,
  handleSetMiradorState,
  miradorState,
  myRef,
  projectSelected,
  saveMiradorState,
  user,
  viewer,
  setViewer,
}: ProjectWorkspaceProps) {
  const isEditor = projectSelected.rights !== ITEM_RIGHTS.READER;
  const language = user.preferredLanguage
    ? user.preferredLanguage
    : navigator.language.split('-')[0];

  return (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        padding: 2,
        paddingRight: 0.5,
      }}
    >
      <ProjectLinkBanner viewer={viewer} />
      <Box
        sx={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}
      >
        <Grid sx={{ flexGrow: 1, minWidth: 0 }}>
          <MiradorViewer
            language={language}
            miradorState={miradorState!}
            setMiradorState={handleSetMiradorState}
            project={projectSelected}
            saveMiradorState={saveMiradorState}
            viewer={viewer}
            setViewer={setViewer}
            ref={myRef}
            HandleSetIsRunning={HandleSetIsRunning}
            useEditionPlugins={isEditor}
            user={user}
          />
        </Grid>
      </Box>
    </Box>
  );
}
