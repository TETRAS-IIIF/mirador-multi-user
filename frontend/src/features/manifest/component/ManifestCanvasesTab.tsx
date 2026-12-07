import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import UndoIcon from '@mui/icons-material/Undo';
import { CanvasListEditor, type CanvasListT } from './CanvasListEditor.tsx';
import { ManifestSaveErrorDetails } from '../validation/ManifestSaveErrorDetails.tsx';
import type { ManifestCanvasEditor } from '../hooks/useManifestCanvasEditor.ts';
import {
  canvasesMissingMedia,
  manifestWithCanvases,
  removedCanvases,
  type ResolveMedia,
} from '../utils/manifestCanvases.ts';

/** Annotations attached to a removed canvas; null: could not be counted. */
export type CountAnnotations = (canvasId: string) => Promise<number>;

interface RemovedWarning {
  label: string;
  /** null when the count failed: the warning is then generic. */
  count: number | null;
}

interface ManifestCanvasesTabProps {
  editor: ManifestCanvasEditor;
  /** Linked (external) manifests are not stored in MMU: read only. */
  linked: boolean;
  /** Saves the whole manifest JSON; rejects when the save fails. */
  save: (json: Record<string, unknown>) => Promise<void>;
  resolveMedia: ResolveMedia;
  countAnnotations: CountAnnotations;
  t: CanvasListT;
}

/**
 * The "Canvases" tab of a manifest's edit dialog: the canvases of a manifest
 * stored in MMU, edited like in the creation wizard (add, remove, reorder,
 * rename, replace media), then saved as the manifest's JSON.
 */
export const ManifestCanvasesTab = ({
  editor,
  linked,
  save,
  resolveMedia,
  countAnnotations,
  t,
}: ManifestCanvasesTabProps) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [warnings, setWarnings] = useState<RemovedWarning[] | null>(null);
  const { manifest, model, canvases, setCanvases, dirty, pendingSizes } =
    editor;

  if (linked) {
    return (
      <Alert severity="info" data-testid="canvases-read-only">
        {t('manifestCanvases.linkedReadOnly')}
      </Alert>
    );
  }
  if (!manifest || !model) {
    return (
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', p: 2 }}>
        <CircularProgress size={16} />
        <Typography variant="body2">{t('manifestCanvases.loading')}</Typography>
      </Stack>
    );
  }

  const missing = canvasesMissingMedia(model, canvases).length > 0;
  const empty = canvases.length === 0;

  const doSave = async () => {
    setWarnings(null);
    setSaving(true);
    setError(null);
    try {
      const json = await manifestWithCanvases(
        manifest,
        model,
        canvases,
        resolveMedia,
      );
      await save(json);
      editor.load(json, true);
      setSaved(true);
    } catch (e) {
      console.error('Failed to save canvases', e);
      setError(e ?? new Error('Save failed'));
    } finally {
      setSaving(false);
    }
  };

  /** Warns first when removed canvases have annotations attached. */
  const handleSave = async () => {
    setSaved(false);
    const removed = removedCanvases(model, canvases);
    if (removed.length === 0) return doSave();
    setSaving(true);
    const counted = await Promise.all(
      removed.map(async ({ id, label }) => {
        try {
          return { label, count: await countAnnotations(id) };
        } catch {
          return { label, count: null };
        }
      }),
    );
    setSaving(false);
    const attached = counted.filter((w) => w.count !== 0);
    if (attached.length === 0) return doSave();
    setWarnings(attached);
  };

  return (
    <Stack spacing={1} sx={{ height: '100%', p: 1 }}>
      {/* The canvases scroll; the messages and buttons stay in view. */}
      <Stack spacing={2} sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
        <Typography variant="body2" color="text.secondary">
          {t('manifestCanvases.help')}
        </Typography>
        <CanvasListEditor canvases={canvases} setCanvases={setCanvases} t={t} />
      </Stack>
      {empty && (
        <Alert severity="warning">{t('manifestCanvases.noCanvas')}</Alert>
      )}
      {missing && <Alert severity="warning">{t('no_media_error')}</Alert>}
      {error !== null && (
        <Alert
          severity="error"
          action={
            <Button color="inherit" size="small" onClick={() => void doSave()}>
              {t('retry')}
            </Button>
          }
        >
          {t('manifestCanvases.saveFailed')}
          <ManifestSaveErrorDetails error={error} t={t} fallback="" />
        </Alert>
      )}
      <Stack
        direction="row"
        spacing={1}
        sx={{ alignItems: 'center', justifyContent: 'flex-end' }}
      >
        {pendingSizes > 0 && (
          <Typography variant="body2">
            {t('manifestWizard.readingSizes')}
          </Typography>
        )}
        {!dirty && saved && (
          <Typography variant="body2" color="success.main" role="status">
            {t('manifestCanvases.saved')}
          </Typography>
        )}
        <Button
          variant="outlined"
          startIcon={<UndoIcon />}
          disabled={!dirty || saving}
          onClick={() => {
            editor.reset();
            setError(null);
          }}
        >
          {t('manifestCanvases.undoChanges')}
        </Button>
        <Button
          variant="contained"
          startIcon={saving ? <CircularProgress size={16} /> : <SaveIcon />}
          disabled={!dirty || saving || pendingSizes > 0 || missing || empty}
          onClick={() => void handleSave()}
        >
          {t('manifestCanvases.save')}
        </Button>
      </Stack>
      <Dialog
        open={warnings !== null}
        onClose={() => setWarnings(null)}
        aria-labelledby="removed-canvases-title"
        sx={{ zIndex: 1400 }}
      >
        <DialogTitle id="removed-canvases-title">
          {t('manifestCanvases.removeTitle')}
        </DialogTitle>
        <DialogContent>
          {(warnings ?? []).map((w, index) => (
            <DialogContentText key={index}>
              {w.count === null
                ? t('manifestCanvases.removeUnknown', { label: w.label })
                : t('manifestCanvases.removeWarning', {
                    label: w.label,
                    count: w.count,
                  })}
            </DialogContentText>
          ))}
          <Box sx={{ mt: 1 }}>
            <DialogContentText>
              {t('manifestCanvases.removeHint')}
            </DialogContentText>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setWarnings(null)} autoFocus>
            {t('keepEditing')}
          </Button>
          <Button color="error" onClick={() => void doSave()}>
            {t('manifestCanvases.removeAndSave')}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
};
