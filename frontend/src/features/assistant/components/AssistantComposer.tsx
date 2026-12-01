import {
  Chip,
  IconButton,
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

interface AssistantComposerProps {
  input: string;
  onInputChange: (value: string) => void;
  running: boolean;
  regionSelection: RegionSelection | null;
  selectingRegion: boolean;
  onToggleRegion: () => void;
  onClearRegion: () => void;
  onSubmit: () => void;
  onStop: () => void;
}

/** Bottom of the panel: selected region, message field, send / stop. */
export function AssistantComposer({
  input,
  onInputChange,
  running,
  regionSelection,
  selectingRegion,
  onToggleRegion,
  onClearRegion,
  onSubmit,
  onStop,
}: AssistantComposerProps) {
  const { t } = useTranslation();
  const regionLabel = t(
    regionSelection ? 'assistant.removeRegion' : 'assistant.selectRegion',
  );
  return (
    <>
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
        <Tooltip title={regionLabel}>
          <span>
            <IconButton
              aria-label={regionLabel}
              aria-pressed={selectingRegion}
              color={selectingRegion || regionSelection ? 'primary' : 'default'}
              disabled={running}
              onClick={onToggleRegion}
            >
              <CropFreeIcon />
            </IconButton>
          </span>
        </Tooltip>
        <TextField
          fullWidth
          multiline
          maxRows={6}
          size="small"
          value={input}
          placeholder={
            running
              ? t('assistant.addWhileRunning')
              : t('assistant.placeholder')
          }
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              onSubmit();
            }
          }}
          slotProps={{
            htmlInput: { 'aria-label': t('assistant.placeholder') },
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
