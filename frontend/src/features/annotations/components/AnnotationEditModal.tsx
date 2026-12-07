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
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (annotation) {
      setValue(JSON.stringify(annotation, null, 2));
      setError(null);
    }
  }, [annotation]);

  // Close only once the save succeeded: on failure the dialog stays open
  // with the edited JSON and the error, so nothing is lost.
  const handleSave = async (save = onSave) => {
    let parsed: Record<string, any>;
    try {
      parsed = JSON.parse(value);
    } catch (e) {
      setError(t('annotations.invalidJson', { message: (e as Error).message }));
      return;
    }
    setError(null);
    if (!annotationId) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await save(parsed);
    } catch (e) {
      setError(
        (e instanceof Error && e.message) || t('annotations.errors.saveFailed'),
      );
      return;
    } finally {
      setSaving(false);
    }
    onClose();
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
          disabled={saving}
          variant={onSaveAndAccept ? 'outlined' : 'contained'}
        >
          {t('annotations.save')}
        </Button>
        {onSaveAndAccept && (
          <Button
            onClick={() => handleSave(onSaveAndAccept)}
            disabled={saving}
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
