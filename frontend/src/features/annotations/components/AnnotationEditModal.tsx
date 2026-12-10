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
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useUnsavedChangesGuard } from '../../../utils/customHooks/useUnsavedChangesGuard.tsx';

interface AnnotationEditModalProps {
  open: boolean;
  /** The W3C annotation, as edited and saved. */
  annotation: Record<string, unknown> | null;
  onClose: () => void;
  /**
   * Resolves once saved, or with `false` when not saved but nothing is wrong
   * either (a conflict, shown through `conflict`): the dialog stays open.
   * Rejects with the message to show.
   */
  onSave: (updated: Record<string, any>) => Promise<boolean | void>;
  /** Drafts: save the changes and publish in one step. */
  onSaveAndAccept?: (updated: Record<string, any>) => Promise<boolean | void>;
  annotationId: string | null;
  /**
   * Someone else saved the annotation meanwhile: their version. The dialog
   * offers to see it, to save the edits over it, or to drop the edits.
   */
  conflict?: Record<string, unknown> | null;
  /** The user dropped their edits for the other version. */
  onConflictResolved?: () => void;
}

export const AnnotationEditModal = ({
  open,
  annotation,
  annotationId,
  onClose,
  onSave,
  onSaveAndAccept,
  conflict = null,
  onConflictResolved,
}: AnnotationEditModalProps) => {
  const { t } = useTranslation();
  const [value, setValue] = useState('');
  // The JSON the edits started from: the annotation, or the other version
  // once the user dropped their edits for it.
  const [baseline, setBaseline] = useState('');
  const isDirty =
    open && annotation !== null && baseline !== '' && value !== baseline;
  // Escape, backdrop and Cancel ask first while the JSON holds edits.
  const { requestClose, confirmDialog } = useUnsavedChangesGuard(isDirty);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showTheirs, setShowTheirs] = useState(false);
  // The last save button used, repeated by "Keep mine and save".
  const lastAccept = useRef(false);

  useEffect(() => {
    if (annotation) {
      const json = JSON.stringify(annotation, null, 2);
      setValue(json);
      setBaseline(json);
      setError(null);
    }
  }, [annotation]);

  // Never closes while saving, edited or not: the result would be lost.
  const close = () => {
    if (saving) return;
    requestClose(onClose);
  };

  const discardMine = () => {
    if (!conflict) return;
    const json = JSON.stringify(conflict, null, 2);
    setValue(json);
    setBaseline(json);
    setError(null);
    setShowTheirs(false);
    onConflictResolved?.();
  };

  // Close only once the save succeeded: on failure the dialog stays open
  // with the edited JSON and the error, so nothing is lost.
  const handleSave = async (accept = false) => {
    lastAccept.current = accept;
    // Read at call time: after a conflict it saves over the new version.
    const save = accept && onSaveAndAccept ? onSaveAndAccept : onSave;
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
    let saved: boolean | void;
    try {
      saved = await save(parsed);
    } catch (e) {
      setError(
        (e instanceof Error && e.message) || t('annotations.errors.saveFailed'),
      );
      return;
    } finally {
      setSaving(false);
    }
    if (saved === false) return;
    onClose();
  };

  return (
    <Dialog open={open} onClose={close} maxWidth="md" fullWidth>
      <DialogTitle>{t('annotations.editAnnotation')}</DialogTitle>
      <DialogContent dividers>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        {conflict && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            {t('annotations.conflict.message')}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
              <Button
                size="small"
                onClick={() => setShowTheirs((shown) => !shown)}
              >
                {t(
                  showTheirs
                    ? 'annotations.conflict.hideTheirs'
                    : 'annotations.conflict.seeTheirs',
                )}
              </Button>
              <Button
                size="small"
                variant="contained"
                disabled={saving}
                onClick={() => handleSave(lastAccept.current)}
              >
                {t('annotations.conflict.keepMine')}
              </Button>
              <Button size="small" disabled={saving} onClick={discardMine}>
                {t('annotations.conflict.discardMine')}
              </Button>
            </Box>
            {showTheirs && (
              <Box sx={{ mt: 1 }}>
                {t('annotations.conflict.theirs')}
                <Box
                  component="pre"
                  aria-label={t('annotations.conflict.theirs')}
                  sx={{
                    maxHeight: 200,
                    overflow: 'auto',
                    fontSize: 12,
                    m: 0,
                    mt: 0.5,
                  }}
                >
                  {JSON.stringify(conflict, null, 2)}
                </Box>
              </Box>
            )}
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
        <Button onClick={close} disabled={saving}>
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
            onClick={() => handleSave(true)}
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
