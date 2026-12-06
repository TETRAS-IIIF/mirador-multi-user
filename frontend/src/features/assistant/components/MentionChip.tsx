import { createContext, type ReactNode, useContext } from 'react';
import { Avatar, Box, Chip, Tooltip, Typography } from '@mui/material';
import CancelIcon from '@mui/icons-material/Cancel';
import { useTranslation } from 'react-i18next';
import type { Mention, MentionKind } from '../mentions.ts';
import { MentionIcon } from './MentionIcon.tsx';

type Lookup = (kind: MentionKind, id: string) => Mention | undefined;

const MentionLookupContext = createContext<Lookup | null>(null);

/**
 * Lets chips of past messages find what they mention (thumbnail, link):
 * the panel knows its viewer, media and manifests.
 */
export function MentionLookupProvider({
  lookup,
  children,
}: {
  lookup: Lookup;
  children: ReactNode;
}) {
  return (
    <MentionLookupContext.Provider value={lookup}>
      {children}
    </MentionLookupContext.Provider>
  );
}

interface MentionChipProps {
  mention: Mention;
  /** Without a media to open: what a click does (e.g. show it in the viewer). */
  onOpen?: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  'data-testid'?: string;
}

/**
 * A mentioned MMU element: its thumbnail (or icon) and label. Hovering
 * shows a preview; a click opens its media in a new tab when it has one.
 */
export function MentionChip({
  mention,
  onOpen,
  onDelete,
  deleteLabel,
  'data-testid': testId,
}: MentionChipProps) {
  const { t } = useTranslation();
  const lookup = useContext(MentionLookupContext);
  const known = lookup?.(mention.kind, mention.id);
  const thumbnail = mention.thumbnail ?? known?.thumbnail;
  const href = mention.href ?? known?.href;
  const detail = mention.detail ?? known?.detail;
  const kind = t(`assistant.mentionKind.${mention.kind}`);
  const open = href
    ? () => window.open(href, '_blank', 'noopener,noreferrer')
    : onOpen;

  const preview = (
    <Box sx={{ maxWidth: 220 }} data-testid="mention-preview">
      {thumbnail && (
        <Box
          component="img"
          src={thumbnail}
          alt=""
          sx={{
            display: 'block',
            maxWidth: 200,
            maxHeight: 200,
            mb: 0.5,
            borderRadius: 0.5,
          }}
        />
      )}
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {mention.label}
      </Typography>
      <Typography variant="caption" component="div">
        {[kind, detail].filter(Boolean).join(' · ')}
      </Typography>
      {href && (
        <Typography variant="caption" component="div" sx={{ opacity: 0.8 }}>
          {t('assistant.mentionOpen')}
        </Typography>
      )}
    </Box>
  );

  return (
    <Tooltip title={preview} placement="top" enterDelay={300}>
      <Chip
        size="small"
        variant="outlined"
        component="span"
        {...(thumbnail
          ? {
              avatar: (
                <Avatar
                  variant="rounded"
                  src={thumbnail}
                  alt=""
                  data-testid="mention-thumbnail"
                />
              ),
            }
          : { icon: <MentionIcon kind={mention.kind} /> })}
        label={mention.label}
        aria-label={`${kind}: ${mention.label}`}
        data-testid={testId}
        sx={{ mx: 0.25, verticalAlign: 'middle', maxWidth: 220 }}
        onClick={open}
        onDelete={onDelete}
        deleteIcon={
          onDelete ? <CancelIcon aria-label={deleteLabel} /> : undefined
        }
      />
    </Tooltip>
  );
}
