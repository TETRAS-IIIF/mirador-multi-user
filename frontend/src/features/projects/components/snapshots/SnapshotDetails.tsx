import { ReactNode, Ref, useEffect, useRef } from 'react';
import {
  Alert,
  Box,
  Button,
  Divider,
  IconButton,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import EditIcon from '@mui/icons-material/Edit';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Snapshot } from '../../types/types.ts';
import { SnapshotCardEditor } from '../../../explore/components/SnapshotCardEditor.tsx';
import { SnapshotStatusChip } from './SnapshotStatusChip.tsx';
import {
  copyText,
  embedCode,
  snapshotDate,
  snapshotStatus,
  snapshotUrl,
} from './snapshotUtils.ts';

interface SnapshotDetailsHeaderProps {
  snapshot: Snapshot;
  exploreEnabled: boolean;
  onBack: () => void;
  onRename: () => void;
  /**
   * More buttons, shown before Rename (e.g. "Update from project").
   * Each should be a small `Button` (`size="small"`), with an icon.
   */
  actions?: ReactNode;
  /** The "← Snapshots" button, to move the focus there. */
  backRef?: Ref<HTMLButtonElement>;
}

/** "← Snapshots", then the title, its status and the header actions. */
export const SnapshotDetailsHeader = ({
  snapshot,
  exploreEnabled,
  onBack,
  onRename,
  actions,
  backRef,
}: SnapshotDetailsHeaderProps) => {
  const { t, i18n } = useTranslation();
  const date = snapshotDate(snapshot);
  const meta = [
    date ? dayjs(date).locale(i18n.language).format('LL') : null,
    snapshot.creator,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Stack spacing={1} sx={{ minWidth: 0 }}>
      <Box>
        <Button
          size="small"
          startIcon={<ArrowBackIcon />}
          onClick={onBack}
          ref={backRef}
        >
          {t('snapshots')}
        </Button>
      </Box>
      <Stack
        direction="row"
        spacing={1}
        useFlexGap
        sx={{
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          minWidth: 0,
        }}
      >
        <Box sx={{ minWidth: 0, flex: '1 1 200px' }}>
          <Typography
            variant="h6"
            component="h3"
            sx={{ overflowWrap: 'anywhere' }}
            data-testid="snapshot-details-title"
          >
            {snapshot.title}
          </Typography>
          <Stack
            direction="row"
            spacing={1}
            useFlexGap
            sx={{ alignItems: 'center', flexWrap: 'wrap' }}
          >
            <Typography variant="body2" color="text.secondary">
              {meta}
            </Typography>
            <SnapshotStatusChip
              status={snapshotStatus(snapshot, exploreEnabled)}
            />
          </Stack>
        </Box>
        <Stack
          direction="row"
          spacing={1}
          useFlexGap
          sx={{ flexWrap: 'wrap' }}
          data-testid="snapshot-details-actions"
        >
          {actions}
          <Button size="small" startIcon={<EditIcon />} onClick={onRename}>
            {t('snapshotTab.rename')}
          </Button>
        </Stack>
      </Stack>
    </Stack>
  );
};

const SectionTitle = ({ children }: { children: ReactNode }) => (
  <Typography variant="overline" component="h4" color="text.secondary">
    {children}
  </Typography>
);

interface SnapshotDetailsProps {
  snapshot: Snapshot;
  exploreEnabled: boolean;
  /** Scrolls to this section when the details open. */
  focus?: 'embed';
  onBack: () => void;
  onRename: () => void;
  onDelete: () => void;
  /** Extra header buttons, passed to `SnapshotDetailsHeader`. */
  headerActions?: ReactNode;
}

/**
 * One snapshot, in place of the list: its link and embed code, its Explore
 * card, and Delete.
 */
export const SnapshotDetails = ({
  snapshot,
  exploreEnabled,
  focus,
  onBack,
  onRename,
  onDelete,
  headerActions,
}: SnapshotDetailsProps) => {
  const { t } = useTranslation();
  const url = snapshotUrl(snapshot.hash);
  const code = embedCode(url);
  const takenDown = snapshot.moderation === 'taken_down';
  const embedRef = useRef<HTMLTextAreaElement | null>(null);
  const backRef = useRef<HTMLButtonElement | null>(null);

  // The view replaced the list: move the focus into it.
  useEffect(() => {
    if (focus === 'embed') {
      embedRef.current?.scrollIntoView?.({ block: 'center' });
      embedRef.current?.focus();
    } else {
      backRef.current?.focus();
    }
  }, [focus, snapshot.id]);

  const copyLink = () =>
    copyText(url, t('toastSuccessSnapshot'), t('snapshotTab.copyFailed'));
  const copyEmbed = () =>
    copyText(code, t('iframe_copied'), t('snapshotTab.copyFailed'));

  return (
    <Stack
      spacing={2}
      sx={{ width: '100%', minWidth: 0 }}
      data-testid="snapshot-details"
    >
      <SnapshotDetailsHeader
        snapshot={snapshot}
        exploreEnabled={exploreEnabled}
        onBack={onBack}
        onRename={onRename}
        actions={headerActions}
        backRef={backRef}
      />
      {takenDown && (
        <Alert severity="error">{t('snapshotTab.takenDownMessage')}</Alert>
      )}
      <Divider />

      <Stack spacing={1.5} component="section" aria-labelledby="snapshot-share">
        <SectionTitle>
          <span id="snapshot-share">{t('snapshotTab.share')}</span>
        </SectionTitle>
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: 'center', minWidth: 0 }}
        >
          <TextField
            size="small"
            fullWidth
            label={t('snapshotTab.link')}
            value={url}
            slotProps={{ input: { readOnly: true } }}
            onFocus={(e) => e.target.select()}
          />
          <Tooltip title={t('snapshotTab.copyLink')}>
            <IconButton
              aria-label={t('snapshotTab.copyLink')}
              onClick={copyLink}
            >
              <ContentCopyIcon />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('snapshotTab.open')}>
            <IconButton
              aria-label={t('snapshotTab.open')}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
            >
              <OpenInNewIcon />
            </IconButton>
          </Tooltip>
        </Stack>
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: 'flex-start', minWidth: 0 }}
        >
          <TextField
            size="small"
            fullWidth
            multiline
            label={t('snapshotTab.embedCode')}
            value={code}
            slotProps={{
              input: {
                readOnly: true,
                sx: { fontFamily: 'monospace', fontSize: 13 },
              },
              htmlInput: { style: { wordBreak: 'break-all' } },
            }}
            inputRef={embedRef}
            onFocus={(e) => e.target.select()}
          />
          <Tooltip title={t('snapshotTab.copyEmbed')}>
            <IconButton
              aria-label={t('snapshotTab.copyEmbed')}
              onClick={copyEmbed}
            >
              <ContentCopyIcon />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>
      <Divider />

      <Stack
        spacing={1.5}
        component="section"
        aria-labelledby="snapshot-explore"
      >
        <SectionTitle>
          <span id="snapshot-explore">{t('explore_column')}</span>
        </SectionTitle>
        {exploreEnabled ? (
          <SnapshotCardEditor
            snapshotId={snapshot.id}
            listingLocked={takenDown}
          />
        ) : (
          <Typography variant="body2" color="text.secondary">
            {t('explore_offForInstance')}
          </Typography>
        )}
      </Stack>
      <Divider />

      <Stack
        spacing={1.5}
        component="section"
        aria-labelledby="snapshot-delete"
      >
        <SectionTitle>
          <span id="snapshot-delete">{t('snapshotTab.deleteSection')}</span>
        </SectionTitle>
        <Typography variant="body2" color="text.secondary">
          {exploreEnabled
            ? t('snapshotTab.deleteHelp')
            : t('snapshotTab.deleteHelpNoExplore')}
        </Typography>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
          <Button color="error" variant="outlined" onClick={onDelete}>
            {t('snapshotTab.delete')}
          </Button>
        </Box>
      </Stack>
    </Stack>
  );
};
