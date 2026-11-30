import { useEffect, useMemo, useState } from 'react';
import {
  Autocomplete,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { tagsOfAnnotation } from '../tagEdit';
import { Annotation } from '../types';

interface BulkTagDialogProps {
  open: boolean;
  annotations: Annotation[];
  suggestions: string[];
  busy?: boolean;
  onClose: () => void;
  onApply: (add: string[], remove: string[]) => void;
}

/** Adds tags to, or removes tags from, every selected annotation. */
export const BulkTagDialog = ({
  open,
  annotations,
  suggestions,
  busy = false,
  onClose,
  onApply,
}: BulkTagDialogProps) => {
  const { t } = useTranslation();
  const [add, setAdd] = useState<string[]>([]);
  const [remove, setRemove] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setAdd([]);
      setRemove([]);
    }
  }, [open]);

  const present = useMemo(
    () => [
      ...new Set(
        annotations.flatMap((a) =>
          tagsOfAnnotation(a as unknown as Record<string, any>),
        ),
      ),
    ],
    [annotations],
  );

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {t('annotations.tagEdit.bulkTitle', { count: annotations.length })}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Autocomplete
            multiple
            freeSolo
            options={suggestions}
            value={add}
            onChange={(_, value) =>
              setAdd(value.map((v) => String(v).trim()).filter(Boolean))
            }
            renderInput={(params) => (
              <TextField {...params} label={t('annotations.tagEdit.toAdd')} />
            )}
          />
          <Autocomplete
            multiple
            options={present}
            value={remove}
            onChange={(_, value) => setRemove(value)}
            renderInput={(params) => (
              <TextField
                {...params}
                label={t('annotations.tagEdit.toRemove')}
              />
            )}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('annotations.cancel')}</Button>
        <Button
          variant="contained"
          disabled={busy || (add.length === 0 && remove.length === 0)}
          onClick={() => onApply(add, remove)}
        >
          {t('annotations.tagEdit.apply')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
