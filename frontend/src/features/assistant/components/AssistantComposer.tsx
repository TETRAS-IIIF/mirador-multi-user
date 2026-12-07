import { useEffect, useRef } from 'react';
import {
  Avatar,
  Chip,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Paper,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import StopIcon from '@mui/icons-material/Stop';
import CropFreeIcon from '@mui/icons-material/CropFree';
import { useTranslation } from 'react-i18next';
import type { RegionSelection } from '../useRegionSelection.ts';
import type { MentionsState } from '../useMentions.ts';
import { MentionIcon } from './MentionIcon.tsx';
import { MentionChip } from './MentionChip.tsx';
import { registerMentionInsert } from '../mentionBridge.ts';

interface AssistantComposerProps {
  input: string;
  onInputChange: (value: string) => void;
  running: boolean;
  /** Region selection: only where a viewer is open (project page). */
  regionSelection?: RegionSelection | null;
  selectingRegion?: boolean;
  onToggleRegion?: () => void;
  onClearRegion?: () => void;
  onSubmit: () => void;
  onStop: () => void;
  /** The @ picker; without it, @ is plain text. */
  mentions?: MentionsState;
}

/** Bottom of the panel: @ picker, selected region and mentions, message field, send / stop. */
export function AssistantComposer({
  input,
  onInputChange,
  running,
  regionSelection = null,
  selectingRegion = false,
  onToggleRegion,
  onClearRegion,
  onSubmit,
  onStop,
  mentions,
}: AssistantComposerProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  // Also while an answer runs: the note sent to it can mention elements.
  const picking = Boolean(mentions?.open);

  // "Mention to the assistant" from a media or manifest tile: added at the end.
  const latest = useRef({ input, onInputChange, mentions });
  latest.current = { input, onInputChange, mentions };
  useEffect(
    () =>
      registerMentionInsert((candidate) => {
        const { input, onInputChange, mentions } = latest.current;
        if (!mentions) return;
        const next = mentions.add(candidate, input);
        latest.current = { ...latest.current, input: next.text };
        onInputChange(next.text);
        requestAnimationFrame(() => {
          inputRef.current?.focus();
          inputRef.current?.setSelectionRange(next.caret, next.caret);
        });
      }),
    [],
  );

  const change = (value: string, caret: number) => {
    onInputChange(value);
    mentions?.track(value, caret);
  };

  const pickAt = (index: number) => {
    const candidate = mentions?.options[index];
    if (!mentions || !candidate) return;
    const next = mentions.pick(candidate, input);
    if (!next) return;
    onInputChange(next.text);
    // Back in the field, after the inserted mention.
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (picking && mentions) {
      const count = mentions.options.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        mentions.setActive((mentions.active + step + count) % count);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pickAt(mentions.active);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        mentions.dismiss();
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    }
  };

  const regionLabel = t(
    regionSelection ? 'assistant.removeRegion' : 'assistant.selectRegion',
  );
  const picked = mentions?.picked ?? [];
  return (
    <>
      {picking && mentions && (
        <Paper
          variant="outlined"
          sx={{ mx: 1.5, mt: 1, maxHeight: 240, overflowY: 'auto' }}
        >
          <List
            dense
            disablePadding
            role="listbox"
            aria-label={t('assistant.mentionPicker')}
            data-testid="assistant-mention-options"
          >
            {mentions.options.map((option, index) => (
              <ListItemButton
                key={`${option.kind}:${option.id}`}
                role="option"
                aria-selected={index === mentions.active}
                selected={index === mentions.active}
                // Keep the focus in the field.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pickAt(index)}
              >
                <ListItemIcon sx={{ minWidth: 48 }}>
                  {/* The thumbnail when there is one; the kind's icon
                      otherwise, or when the image fails to load. */}
                  <Avatar
                    variant="rounded"
                    src={option.thumbnail}
                    alt=""
                    slotProps={{ img: { loading: 'lazy' } }}
                    data-testid="mention-option-thumbnail"
                    sx={{
                      width: 36,
                      height: 36,
                      bgcolor: 'action.hover',
                      color: 'text.secondary',
                    }}
                  >
                    <MentionIcon kind={option.kind} />
                  </Avatar>
                </ListItemIcon>
                <ListItemText
                  primary={option.label}
                  secondary={[
                    t(`assistant.mentionKind.${option.kind}`),
                    option.detail,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  slotProps={{
                    primary: { noWrap: true },
                    secondary: { noWrap: true },
                  }}
                />
              </ListItemButton>
            ))}
          </List>
        </Paper>
      )}
      {picked.length > 0 && mentions && (
        <Stack
          direction="row"
          spacing={0.5}
          useFlexGap
          sx={{ flexWrap: 'wrap', px: 1.5, pt: 1 }}
          data-testid="assistant-mentions"
        >
          {picked.map((mention) => (
            <MentionChip
              key={`${mention.kind}:${mention.id}`}
              mention={mention}
              onDelete={() => onInputChange(mentions.remove(mention, input))}
              deleteLabel={t('assistant.removeMention', {
                label: mention.label,
              })}
            />
          ))}
        </Stack>
      )}
      {(selectingRegion || regionSelection) && (
        <Stack direction="row" sx={{ px: 1.5, pt: 1 }}>
          {selectingRegion ? (
            <Typography variant="caption" color="text.secondary">
              {t('assistant.selectingRegion')}
            </Typography>
          ) : (
            regionSelection && (
              <Chip
                size="small"
                icon={<CropFreeIcon />}
                data-testid="assistant-region"
                label={t('assistant.region', {
                  x: regionSelection.region.x,
                  y: regionSelection.region.y,
                  w: regionSelection.region.w,
                  h: regionSelection.region.h,
                })}
                onDelete={onClearRegion}
              />
            )
          )}
        </Stack>
      )}
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'flex-end', p: 1.5 }}
      >
        {onToggleRegion && (
          <Tooltip title={regionLabel}>
            <span>
              <IconButton
                aria-label={regionLabel}
                aria-pressed={selectingRegion}
                color={
                  selectingRegion || regionSelection ? 'primary' : 'default'
                }
                disabled={running}
                onClick={onToggleRegion}
              >
                <CropFreeIcon />
              </IconButton>
            </span>
          </Tooltip>
        )}
        <TextField
          fullWidth
          multiline
          maxRows={6}
          size="small"
          value={input}
          inputRef={inputRef}
          placeholder={
            running
              ? t('assistant.addWhileRunning')
              : t(
                  mentions
                    ? 'assistant.placeholderMentions'
                    : 'assistant.placeholder',
                )
          }
          onChange={(e) =>
            change(
              e.target.value,
              e.target.selectionStart ?? e.target.value.length,
            )
          }
          onSelect={(e) => {
            const target = e.target as HTMLTextAreaElement;
            mentions?.track(target.value, target.selectionStart ?? 0);
          }}
          onBlur={() => mentions?.close()}
          onKeyDown={onKeyDown}
          slotProps={{
            htmlInput: {
              'aria-label': t('assistant.placeholder'),
              ...(mentions
                ? {
                    'aria-autocomplete': 'list',
                    'aria-expanded': picking,
                  }
                : {}),
            },
          }}
        />
        {running ? (
          <IconButton
            aria-label={t('assistant.stop')}
            onClick={onStop}
            color="error"
          >
            <StopIcon />
          </IconButton>
        ) : (
          <IconButton
            aria-label={t('assistant.send')}
            onClick={onSubmit}
            color="primary"
          >
            <SendIcon />
          </IconButton>
        )}
      </Stack>
    </>
  );
}
