import { useEffect, useId, useRef } from 'react';
import {
  AppBar,
  Box,
  Dialog,
  IconButton,
  Toolbar,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import '../../mirador/style/mirador.css';
import { getMiradorViewer, MiradorMode } from '../../mirador/MiradorUtils.ts';
import type { CanvasListT } from './CanvasListEditor.tsx';

interface ManifestPreviewViewerProps {
  manifest: object;
}

/**
 * A read-only Mirador showing `manifest` (JSON, not fetched): no plugin, no
 * annotation editing, no project, so nothing is ever saved.
 */
export const ManifestPreviewViewer = ({
  manifest,
}: ManifestPreviewViewerProps) => {
  const id = `mmu-manifest-preview-${useId().replace(/[^\w-]/g, '')}`;
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const viewer = getMiradorViewer(
      MiradorMode.PREVIEW,
      id,
      navigator.language.split('-')[0],
      { manifest },
    );
    return () => viewer?.unmount?.();
  }, [id, manifest]);

  return (
    <Box
      ref={ref}
      id={id}
      data-testid="manifest-preview-viewer"
      sx={{ position: 'relative', width: '100%', height: '100%' }}
    />
  );
};

interface ManifestPreviewDialogProps {
  /** The manifest to show; the dialog is closed while it is null. */
  manifest: object | null;
  onClose: () => void;
  t: CanvasListT;
}

/** Full-screen preview of a manifest in the viewer, read-only. */
export const ManifestPreviewDialog = ({
  manifest,
  onClose,
  t,
}: ManifestPreviewDialogProps) => (
  <Dialog
    fullScreen
    open={manifest !== null}
    onClose={onClose}
    aria-labelledby="manifest-preview-title"
  >
    <AppBar sx={{ position: 'relative' }}>
      <Toolbar variant="dense">
        <Typography
          id="manifest-preview-title"
          variant="h6"
          component="h2"
          sx={{ flex: 1 }}
        >
          {t('manifestPreview.title')}
        </Typography>
        <Typography variant="body2" sx={{ mr: 2 }}>
          {t('manifestPreview.readOnly')}
        </Typography>
        <IconButton
          edge="end"
          color="inherit"
          onClick={onClose}
          aria-label={t('manifestPreview.close')}
        >
          <CloseIcon />
        </IconButton>
      </Toolbar>
    </AppBar>
    <Box sx={{ flex: 1, minHeight: 0, position: 'relative' }}>
      {manifest && <ManifestPreviewViewer manifest={manifest} />}
    </Box>
  </Dialog>
);
