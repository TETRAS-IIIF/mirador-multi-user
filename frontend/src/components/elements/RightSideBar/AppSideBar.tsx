import PermMediaOutlinedIcon from '@mui/icons-material/PermMediaOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import { useTranslation } from 'react-i18next';
import { RightSideBar, type SideBarPanel } from './RightSideBar.tsx';
import {
  isAssistantEnabled,
  type AssistantPage,
} from '../../../features/assistant/api.ts';
import { useAssistantSidePanel } from '../../../features/assistant/components/AssistantDock.tsx';
import type { ProjectReview } from '../../../features/assistant/reviewRoute.ts';
import {
  MANIFESTS_PANEL,
  MEDIA_PANEL,
} from '../../../features/library/libraryUtils.ts';
import { MediaLibrary } from '../../../features/media/component/MediaLibrary.tsx';
import { ManifestLibrary } from '../../../features/manifest/component/ManifestLibrary.tsx';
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
  /** The open project's review queue, from the address; null: closed. */
  projectReview?: ProjectReview | null;
  /** Opens (filters) or closes (null) it, in the address. */
  onProjectReviewChange?: (review: ProjectReview | null) => void;
}

/**
 * The app's right side bar and its panels: the assistant (when the
 * frontend is built with it), the user's media and their manifests. A new
 * panel is one more entry in the list.
 */
export function AppSideBar(props: AppSideBarProps) {
  const { t } = useTranslation();
  const assistant = isAssistantEnabled();
  const group = props.userPersonalGroup;
  const media: SideBarPanel = {
    id: MEDIA_PANEL,
    title: `${t('library.media')} (${props.medias.length})`,
    icon: <PermMediaOutlinedIcon />,
    showLabel: t('library.openMedia'),
    hideLabel: t('library.closeMedia'),
    content: group ? (
      <MediaLibrary
        medias={props.medias}
        user={props.user}
        userPersonalGroup={group}
        fetchMediaForUser={props.fetchMediaForUser}
        canMention={assistant}
      />
    ) : null,
  };
  const manifests: SideBarPanel = {
    id: MANIFESTS_PANEL,
    title: `${t('library.manifests')} (${props.manifests.length})`,
    icon: <ArticleOutlinedIcon />,
    showLabel: t('library.openManifests'),
    hideLabel: t('library.closeManifests'),
    content: group ? (
      <ManifestLibrary
        manifests={props.manifests}
        user={props.user}
        userPersonalGroup={group}
        fetchManifestForUser={props.fetchManifestForUser}
        canMention={assistant}
      />
    ) : null,
  };
  return assistant ? (
    <SideBarWithAssistant {...props} panels={[media, manifests]} />
  ) : (
    <RightSideBar panels={[media, manifests]} />
  );
}

function SideBarWithAssistant({
  panels,
  user,
  medias,
  manifests,
  projectId,
  projectTitle,
  page,
  viewer,
  projectReview,
  onProjectReviewChange,
}: AppSideBarProps & { panels: SideBarPanel[] }) {
  const assistant = useAssistantSidePanel({
    projectId,
    projectTitle,
    page,
    viewer,
    language: user.preferredLanguage || navigator.language.split('-')[0],
    userId: user.id,
    medias,
    manifests,
    review: projectReview,
    onReviewChange: onProjectReviewChange,
  });
  return <RightSideBar panels={[assistant, ...panels]} />;
}
