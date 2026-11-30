import {
  Box,
  Button,
  IconButton,
  Toolbar,
  Tooltip,
  Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import DeleteIcon from '@mui/icons-material/Delete';
import DownloadIcon from '@mui/icons-material/Download';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import { useTranslation } from 'react-i18next';

interface BulkActionToolbarProps {
  selectedCount: number;
  /** Drafts in the selection that the user may accept or reject. */
  draftCount?: number;
  busy?: boolean;
  onDownload: () => void;
  onDelete: () => void;
  onAccept?: () => void;
  onReject?: () => void;
  /** Editable annotations in the selection, for the tags dialog. */
  editableCount?: number;
  onTags?: () => void;
}

export const BulkActionToolbar = ({
  selectedCount,
  draftCount = 0,
  busy = false,
  onDownload,
  onDelete,
  onAccept,
  onReject,
  editableCount = 0,
  onTags,
}: BulkActionToolbarProps) => {
  const { t } = useTranslation();

  if (selectedCount === 0) return null;

  return (
    <Toolbar
      sx={{
        bgcolor: 'primary.lighter',
        borderRadius: 1,
        display: 'flex',
        justifyContent: 'space-between',
        minHeight: '48px !important',
        px: 2,
      }}
    >
      <Typography variant="subtitle1">
        {selectedCount} {t('annotations.selected')}
      </Typography>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {draftCount > 0 && onAccept && (
          <Button
            size="small"
            color="success"
            variant="contained"
            startIcon={<CheckIcon />}
            disabled={busy}
            onClick={onAccept}
          >
            {t('annotations.review.acceptCount', { count: draftCount })}
          </Button>
        )}
        {draftCount > 0 && onReject && (
          <Button
            size="small"
            color="error"
            variant="outlined"
            startIcon={<CloseIcon />}
            disabled={busy}
            onClick={onReject}
          >
            {t('annotations.review.rejectCount', { count: draftCount })}
          </Button>
        )}
        {editableCount > 0 && onTags && (
          <Button
            size="small"
            startIcon={<LocalOfferIcon />}
            disabled={busy}
            onClick={onTags}
          >
            {t('annotations.tagEdit.bulkButton', { count: editableCount })}
          </Button>
        )}
        <Tooltip title={t('annotations.downloadSelected')}>
          <IconButton onClick={onDownload} color="primary">
            <DownloadIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title={t('annotations.deleteSelected')}>
          <span>
            <IconButton onClick={onDelete} color="error" disabled={busy}>
              <DeleteIcon />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
    </Toolbar>
  );
};
