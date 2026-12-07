import { Box, Button, Chip, Paper, Stack, Typography } from '@mui/material';
import LayersIcon from '@mui/icons-material/Layers';
import { useTranslation } from 'react-i18next';
import { usePanelWindow } from '../../../components/elements/RightSideBar/panelWindow.ts';
import type { ManifestDiff } from '../manifestProposal.ts';

interface ManifestProposalCardProps {
  diff: ManifestDiff;
  /** Main action (fill the form, review and create…); none: copy only. */
  action?: { label: string; onClick: () => void };
  /** Shown once the action was used. */
  applied?: boolean;
}

/** A manifest suggestion from the assistant: fields and new canvases. */
export function ManifestProposalCard({
  diff,
  action,
  applied,
}: ManifestProposalCardProps) {
  const { t } = useTranslation();
  // In a window of its own, the clipboard needs that (focused) window.
  const panelWindow = usePanelWindow();
  const canvases = diff.newCanvases ?? [];
  const layered = canvases.filter((c) => c.layers.length > 1).length;
  const previews = canvases
    .map((c) => c.layers[0]?.thumbnailUrl)
    .filter((url): url is string => Boolean(url))
    .slice(0, 6);

  return (
    <Paper variant="outlined" sx={{ p: 1 }} data-testid="manifest-diff">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>
          {t('assistant.manifestSuggestions')}
        </Typography>
        <Chip
          size="small"
          color="warning"
          variant="outlined"
          label={t('assistant.notSaved')}
        />
      </Stack>
      {diff.fields.map((f) => (
        <Box key={f.field} sx={{ mt: 1 }}>
          <Typography variant="caption" color="text.secondary">
            {f.field}
          </Typography>
          {f.current !== null &&
            f.current !== undefined &&
            f.current !== '' && (
              <Typography
                variant="body2"
                sx={{ textDecoration: 'line-through' }}
              >
                {String(f.current)}
              </Typography>
            )}
          <Stack direction="row" sx={{ alignItems: 'center' }} spacing={1}>
            <Typography variant="body2" sx={{ flexGrow: 1 }}>
              {String(f.suggested)}
            </Typography>
            <Button
              size="small"
              onClick={() =>
                panelWindow.navigator.clipboard?.writeText(String(f.suggested))
              }
            >
              {t('assistant.copy')}
            </Button>
          </Stack>
        </Box>
      ))}
      {canvases.length > 0 && (
        <Box sx={{ mt: 1 }} data-testid="manifest-diff-canvases">
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <LayersIcon fontSize="small" color="action" />
            <Typography variant="body2">
              {t('assistant.newCanvases', { count: canvases.length })}
              {layered > 0 &&
                ` · ${t('assistant.withLayers', { count: layered })}`}
            </Typography>
          </Stack>
          {previews.length > 0 && (
            <Stack direction="row" spacing={0.5} sx={{ mt: 0.5 }}>
              {previews.map((url) => (
                <Box
                  key={url}
                  component="img"
                  src={url}
                  alt=""
                  sx={{
                    width: 40,
                    height: 30,
                    objectFit: 'cover',
                    borderRadius: 0.5,
                  }}
                />
              ))}
            </Stack>
          )}
        </Box>
      )}
      {action && (
        <Stack direction="row" sx={{ justifyContent: 'flex-end', mt: 1 }}>
          {applied ? (
            <Typography variant="caption" color="text.secondary">
              {t('assistant.applied')}
            </Typography>
          ) : (
            <Button size="small" variant="contained" onClick={action.onClick}>
              {action.label}
            </Button>
          )}
        </Stack>
      )}
    </Paper>
  );
}
