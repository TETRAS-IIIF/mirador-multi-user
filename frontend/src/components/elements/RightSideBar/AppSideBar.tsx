import CollectionsOutlinedIcon from '@mui/icons-material/CollectionsOutlined';
import { useTranslation } from 'react-i18next';
import { RightSideBar, type SideBarPanel } from './RightSideBar.tsx';
import {
  isAssistantEnabled,
  type AssistantPage,
} from '../../../features/assistant/api.ts';
import { useAssistantSidePanel } from '../../../features/assistant/components/AssistantDock.tsx';
import {
  LIBRARY_PANEL,
  LibraryPanel,
} from '../../../features/library/LibraryPanel.tsx';
import { Media } from '../../../features/media/types/types.ts';
import { Manifest } from '../../../features/manifest/types/types.ts';
import { User } from '../../../features/auth/types/types.ts';
import { UserGroup } from '../../../features/user-group/types/types.ts';

interface AppSideBarProps {
  user: User;
  userPersonalGroup: UserGroup | null;
  medias: Media[];
  manifests: Manifest[];
  fetchMediaForUser: () => void;
  fetchManifestForUser: () => void;
  /** The open project, if any. */
  projectId?: number;
  projectTitle?: string;
  /** Outside a project: the page the user is on. */
  page: AssistantPage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Mirador viewer instance
  viewer: any;
}

/**
 * The app's right side bar and its panels: the assistant (when the
 * frontend is built with it) and the Library. A new panel is one more
 * entry in the list.
 */
export function AppSideBar(props: AppSideBarProps) {
  const { t } = useTranslation();
  const assistant = isAssistantEnabled();
  const library: SideBarPanel = {
    id: LIBRARY_PANEL,
    title: t('library.title'),
    icon: <CollectionsOutlinedIcon />,
    showLabel: t('library.open'),
    hideLabel: t('library.close'),
    content: props.userPersonalGroup ? (
      <LibraryPanel
        medias={props.medias}
        manifests={props.manifests}
        user={props.user}
        userPersonalGroup={props.userPersonalGroup}
        fetchMediaForUser={props.fetchMediaForUser}
        fetchManifestForUser={props.fetchManifestForUser}
        canMention={assistant}
      />
    ) : null,
  };
  return assistant ? (
    <SideBarWithAssistant {...props} library={library} />
  ) : (
    <RightSideBar panels={[library]} />
  );
}

function SideBarWithAssistant({
  library,
  user,
  medias,
  manifests,
  projectId,
  projectTitle,
  page,
  viewer,
}: AppSideBarProps & { library: SideBarPanel }) {
  const assistant = useAssistantSidePanel({
    projectId,
    projectTitle,
    page,
    viewer,
    language: user.preferredLanguage || navigator.language.split('-')[0],
    userId: user.id,
    medias,
    manifests,
  });
  return <RightSideBar panels={[assistant, library]} />;
}
