import { useTranslation } from 'react-i18next';
import AddIcon from '@mui/icons-material/Add';
import FilterAltOffIcon from '@mui/icons-material/FilterAltOff';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import AddLinkIcon from '@mui/icons-material/AddLink';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import { EmptyState, EmptyStateAction } from './EmptyState.tsx';

/*
 * What each empty list says, and its next steps. A list is "filtered" when
 * it has items but the search or filters hide them all: then the way out is
 * to clear them. Buttons that create something are only given to users who
 * may create there.
 */

interface FilterProps {
  /** Items exist but the search or filters hide them all. */
  filtered?: boolean;
  onClearFilters?: () => void;
  dense?: boolean;
}

const useClearAction = (
  onClearFilters?: () => void,
): EmptyStateAction | null => {
  const { t } = useTranslation();
  return onClearFilters
    ? {
        label: t('emptyState.clearFilters'),
        onClick: onClearFilters,
        icon: <FilterAltOffIcon />,
      }
    : null;
};

const present = (
  ...actions: (EmptyStateAction | null | false | undefined)[]
): EmptyStateAction[] =>
  actions.filter((action): action is EmptyStateAction => Boolean(action));

export const ProjectsEmptyState = ({
  filtered,
  onClearFilters,
  onCreate,
}: FilterProps & { onCreate?: () => void }) => {
  const { t } = useTranslation();
  const clear = useClearAction(onClearFilters);
  if (filtered)
    return (
      <EmptyState
        text={t('emptyState.projectsFiltered')}
        actions={present(clear)}
      />
    );
  return (
    <EmptyState
      text={t('emptyState.projects')}
      actions={present(
        onCreate && {
          label: t('emptyState.createProject'),
          onClick: onCreate,
          icon: <AddIcon />,
        },
      )}
    />
  );
};

export const ManifestsEmptyState = ({
  filtered,
  onClearFilters,
  onCreate,
  onLink,
}: FilterProps & { onCreate?: () => void; onLink?: () => void }) => {
  const { t } = useTranslation();
  const clear = useClearAction(onClearFilters);
  if (filtered)
    return (
      <EmptyState
        text={t('emptyState.manifestsFiltered')}
        actions={present(clear)}
      />
    );
  return (
    <EmptyState
      text={t('emptyState.manifests')}
      actions={present(
        onCreate && {
          label: t('emptyState.createManifest'),
          onClick: onCreate,
          icon: <AddIcon />,
        },
        onLink && {
          label: t('emptyState.linkManifest'),
          onClick: onLink,
          icon: <AddLinkIcon />,
        },
      )}
    />
  );
};

export const MediaEmptyState = ({
  filtered,
  onClearFilters,
  onUpload,
  dense,
}: FilterProps & { onUpload?: () => void }) => {
  const { t } = useTranslation();
  const clear = useClearAction(onClearFilters);
  if (filtered)
    return (
      <EmptyState
        dense={dense}
        text={t('emptyState.mediaFiltered')}
        actions={present(clear)}
      />
    );
  return (
    <EmptyState
      dense={dense}
      text={t('emptyState.media')}
      actions={present(
        onUpload && {
          label: t('emptyState.uploadMedia'),
          onClick: onUpload,
          icon: <UploadFileIcon />,
        },
      )}
    />
  );
};

export const GroupsEmptyState = ({
  filtered,
  onClearFilters,
  onCreate,
}: FilterProps & { onCreate?: () => void }) => {
  const { t } = useTranslation();
  const clear = useClearAction(onClearFilters);
  if (filtered)
    return (
      <EmptyState
        text={t('emptyState.groupsFiltered')}
        actions={present(clear)}
      />
    );
  return (
    <EmptyState
      text={t('emptyState.groups')}
      actions={present(
        onCreate && {
          label: t('emptyState.createGroup'),
          onClick: onCreate,
          icon: <AddIcon />,
        },
      )}
    />
  );
};

export const AnnotationsEmptyState = ({
  filtered,
  onClearFilters,
  onOpenProjects,
  canAnnotate,
  dense,
}: FilterProps & { onOpenProjects?: () => void; canAnnotate: boolean }) => {
  const { t } = useTranslation();
  const clear = useClearAction(onClearFilters);
  if (filtered)
    return (
      <EmptyState
        dense={dense}
        text={t('emptyState.annotationsFiltered')}
        actions={present(clear)}
      />
    );
  return (
    <EmptyState
      dense={dense}
      text={t(
        canAnnotate ? 'emptyState.annotations' : 'emptyState.annotationsReader',
      )}
      actions={present(
        canAnnotate &&
          onOpenProjects && {
            label: t('emptyState.openProjects'),
            onClick: onOpenProjects,
          },
      )}
    />
  );
};

export const ReviewEmptyState = ({
  filtered,
  onClearFilters,
  onShowAll,
  dense,
}: FilterProps & { onShowAll?: () => void }) => {
  const { t } = useTranslation();
  const clear = useClearAction(onClearFilters);
  if (filtered)
    return (
      <EmptyState
        dense={dense}
        text={t('emptyState.reviewFiltered')}
        actions={present(clear)}
      />
    );
  return (
    <EmptyState
      dense={dense}
      text={t('emptyState.review')}
      actions={present(
        onShowAll && {
          label: t('emptyState.showAllAnnotations'),
          onClick: onShowAll,
        },
      )}
    />
  );
};

export const AssistantRunsEmptyState = ({
  onAskAssistant,
}: {
  /** Absent when the assistant is off or the user may not annotate. */
  onAskAssistant?: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <EmptyState
      text={t('emptyState.assistantRuns')}
      actions={present(
        onAskAssistant && {
          label: t('emptyState.askAssistant'),
          onClick: onAskAssistant,
          icon: <AutoAwesomeIcon />,
        },
      )}
    />
  );
};

export const SearchEmptyState = ({ onClear }: { onClear: () => void }) => {
  const { t } = useTranslation();
  return (
    <EmptyState
      dense
      text={t('commandPalette.noResults')}
      actions={[{ label: t('emptyState.clearSearch'), onClick: onClear }]}
    />
  );
};
