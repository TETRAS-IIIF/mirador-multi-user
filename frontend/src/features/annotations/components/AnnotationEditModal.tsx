import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
} from '@mui/material';
import Editor from '@monaco-editor/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUnsavedChangesGuard } from '../../../utils/customHooks/useUnsavedChangesGuard.tsx';

interface AnnotationEditModalProps {
  open: boolean;
  /** The W3C annotation, as edited and saved. */
  annotation: Record<string, unknown> | null;
  onClose: () => void;
  onSave: (updated: Record<string, any>) => Promise<void>;
  /** Drafts: save the changes and publish in one step. */
  onSaveAndAccept?: (updated: Record<string, any>) => Promise<void>;
  annotationId: string | null;
}

export const AnnotationEditModal = ({
  open,
  annotation,
  annotationId,
  onClose,
  onSave,
  onSaveAndAccept,
}: AnnotationEditModalProps) => {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  const isDirty =
    open &&
    annotation !== null &&
    value !== '' &&
    value !== JSON.stringify(annotation, null, 2);
  // Escape, backdrop and Cancel ask first while the JSON holds edits, which
  // includes while those edits are being saved.
  const { requestClose, confirmDialog } = useUnsavedChangesGuard(isDirty);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (annotation) {
      setValue(JSON.stringify(annotation, null, 2));
      setError(null);
    }
  }, [annotation]);

  const handleSave = (save = onSave) => {
    try {
      const parsed = JSON.parse(value);
      setError(null);
      if (annotationId) save(parsed);
      onClose();
    } catch (e) {
      setError(t('annotations.invalidJson', { message: (e as Error).message }));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => requestClose(onClose)}
      maxWidth="md"
      fullWidth
    >
      <DialogTitle>{t('annotations.editAnnotation')}</DialogTitle>
      <DialogContent dividers>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        <Box sx={{ height: 500, border: '1px solid #ddd', borderRadius: 1 }}>
          <Editor
            height="100%"
            defaultLanguage="json"
            value={value}
            onChange={(v) => setValue(v ?? '')}
            options={{
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              fontSize: 13,
              tabSize: 2,
              formatOnPaste: true,
            }}
          />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => requestClose(onClose)}>
          {t('annotations.cancel')}
        </Button>
        <Button
          onClick={() => handleSave()}
          variant={onSaveAndAccept ? 'outlined' : 'contained'}
        >
          {t('annotations.save')}
        </Button>
        {onSaveAndAccept && (
          <Button
            onClick={() => handleSave(onSaveAndAccept)}
            variant="contained"
            color="success"
          >
            {t('annotations.review.saveAndAccept')}
          </Button>
        )}
      </DialogActions>
      {confirmDialog}
    </Dialog>
  );
};
