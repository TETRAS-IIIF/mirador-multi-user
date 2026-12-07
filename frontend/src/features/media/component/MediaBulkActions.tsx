import {
  Autocomplete,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Toolbar,
  Tooltip,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DeleteIcon from '@mui/icons-material/Delete';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import ShareIcon from '@mui/icons-material/Share';
import SelectAllIcon from '@mui/icons-material/SelectAll';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import { FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import { LinkUserGroup, UserGroup } from '../../user-group/types/types.ts';
import { lookingForUserGroups } from '../../user-group/api/lookingForUserGroups.ts';
import { Media } from '../types/types.ts';

interface MediaBulkToolbarProps {
  selectedCount: number;
  /** Media of the current page, and whether they are all selected. */
  pageCount: number;
  pageAllSelected: boolean;
  /** Selected media that can be a canvas (images and videos). */
  canvasCount: number;
  busy: boolean;
  onSelectPage: () => void;
  onClear: () => void;
  onTag: () => void;
  onShare: () => void;
  onDelete: () => void;
  onCreateManifest: () => void;
}

/**
 * Always shown above the media list: "Select all on this page" first; once
 * something is selected, the count and the actions on the selection.
 */
export const MediaBulkToolbar = ({
  selectedCount,
  pageCount,
  pageAllSelected,
  canvasCount,
  busy,
  onSelectPage,
  onClear,
  onTag,
  onShare,
  onDelete,
  onCreateManifest,
}: MediaBulkToolbarProps) => {
  const { t } = useTranslation();
  return (
    <Toolbar
      data-testid="media-bulk-toolbar"
      sx={{
        bgcolor: selectedCount ? 'primary.lighter' : undefined,
        borderRadius: 1,
        display: 'flex',
        flexWrap: 'wrap',
        gap: 1,
        minHeight: '48px !important',
        px: 1,
      }}
    >
      <Button
        size="small"
        startIcon={<SelectAllIcon />}
        disabled={busy || pageCount === 0 || pageAllSelected}
        onClick={onSelectPage}
      >
        {t('mediaBulk.selectPage')}
      </Button>
      {selectedCount > 0 && (
        <>
          <Typography variant="subtitle1" role="status" sx={{ mx: 1 }}>
            {t('mediaBulk.selected', { count: selectedCount })}
          </Typography>
          <Button
            size="small"
            startIcon={<CloseIcon />}
            disabled={busy}
            onClick={onClear}
          >
            {t('mediaBulk.clear')}
          </Button>
          <Box sx={{ flexGrow: 1 }} />
          <Button
            size="small"
            variant="outlined"
            startIcon={<LocalOfferIcon />}
            disabled={busy}
            onClick={onTag}
          >
            {t('mediaBulk.addTag')}
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<ShareIcon />}
            disabled={busy}
            onClick={onShare}
          >
            {t('mediaBulk.share')}
          </Button>
          <Tooltip
            title={
              canvasCount === 0
                ? t('mediaBulk.noCanvasMedia')
                : canvasCount < selectedCount
                  ? t('mediaBulk.someNotCanvas', {
                      count: selectedCount - canvasCount,
                    })
                  : ''
            }
          >
            <span>
              <Button
                size="small"
                variant="contained"
                startIcon={<NoteAddIcon />}
                disabled={busy || canvasCount === 0}
                onClick={onCreateManifest}
              >
                {t('mediaBulk.createManifest')}
              </Button>
            </span>
          </Tooltip>
          <Button
            size="small"
            variant="outlined"
            color="error"
            startIcon={<DeleteIcon />}
            disabled={busy}
            onClick={onDelete}
          >
            {t('mediaBulk.delete')}
          </Button>
        </>
      )}
    </Toolbar>
  );
};

interface MediaBulkTagDialogProps {
  open: boolean;
  count: number;
  onClose: () => void;
  onConfirm: (tag: string) => void;
}

export const MediaBulkTagDialog = ({
  open,
  count,
  onClose,
  onConfirm,
}: MediaBulkTagDialogProps) => {
  const { t } = useTranslation();
  const [tag, setTag] = useState('');
  useEffect(() => {
    if (open) setTag('');
  }, [open]);
  const value = tag.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value) onConfirm(value);
  };
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <form onSubmit={submit}>
        <DialogTitle>{t('mediaBulk.tagTitle', { count })}</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ mb: 2 }}>
            {t('mediaBulk.tagHelp')}
          </DialogContentText>
          <TextField
            autoFocus
            fullWidth
            label={t('mediaBulk.tagLabel')}
            value={tag}
            onChange={(event) => setTag(event.target.value)}
            slotProps={{ htmlInput: { maxLength: 100 } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('mediaBulk.cancel')}</Button>
          <Button type="submit" variant="contained" disabled={!value}>
            {t('mediaBulk.addTagConfirm', { count })}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

interface MediaBulkShareDialogProps {
  open: boolean;
  count: number;
  onClose: () => void;
  onConfirm: (group: UserGroup, rights: ITEM_RIGHTS) => void;
}

/** Same rights as sharing one media: Reader by default. */
export const MediaBulkShareDialog = ({
  open,
  count,
  onClose,
  onConfirm,
}: MediaBulkShareDialogProps) => {
  const { t } = useTranslation();
  const [options, setOptions] = useState<UserGroup[]>([]);
  const [group, setGroup] = useState<UserGroup | null>(null);
  const [rights, setRights] = useState<ITEM_RIGHTS>(ITEM_RIGHTS.READER);

  useEffect(() => {
    if (!open) return;
    setGroup(null);
    setOptions([]);
    setRights(ITEM_RIGHTS.READER);
  }, [open]);

  const search = async (input: string) => {
    if (!input) {
      setOptions([]);
      return;
    }
    const links: LinkUserGroup[] = (await lookingForUserGroups(input)) ?? [];
    const groups = links
      .map((link) => link.user_group)
      .filter((g, index, all) => index === all.findIndex((o) => o.id === g.id));
    setOptions(groups);
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('mediaBulk.shareTitle', { count })}</DialogTitle>
      <DialogContent>
        <Autocomplete
          sx={{ mt: 1 }}
          options={options}
          value={group}
          filterOptions={(x) => x}
          getOptionLabel={(option) => option.title}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          onInputChange={(_event, input) => void search(input)}
          onChange={(_event, value) => setGroup(value)}
          noOptionsText={t('mediaBulk.typeToSearch')}
          renderInput={(params) => (
            <TextField {...params} label={t('searchUsersOrGroups')} />
          )}
        />
        <FormControl fullWidth sx={{ mt: 2 }}>
          <InputLabel id="media-bulk-rights">
            {t('mediaBulk.rights')}
          </InputLabel>
          <Select
            labelId="media-bulk-rights"
            label={t('mediaBulk.rights')}
            value={rights}
            onChange={(event) => setRights(event.target.value as ITEM_RIGHTS)}
          >
            <MenuItem value={ITEM_RIGHTS.READER}>{t('reader')}</MenuItem>
            <MenuItem value={ITEM_RIGHTS.EDITOR}>{t('editor')}</MenuItem>
            <MenuItem value={ITEM_RIGHTS.ADMIN}>{t('admin')}</MenuItem>
          </Select>
        </FormControl>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('mediaBulk.cancel')}</Button>
        <Button
          variant="contained"
          disabled={!group}
          onClick={() => group && onConfirm(group, rights)}
        >
          {t('mediaBulk.shareConfirm', { count })}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

interface MediaBulkDeleteDialogProps {
  open: boolean;
  medias: Media[];
  onClose: () => void;
  onConfirm: () => void;
}

/** Media deletion cannot be undone: confirm, with the count and the titles. */
export const MediaBulkDeleteDialog = ({
  open,
  medias,
  onClose,
  onConfirm,
}: MediaBulkDeleteDialogProps) => {
  const { t } = useTranslation();
  const shown = medias.slice(0, 10);
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>
        {t('mediaBulk.deleteTitle', { count: medias.length })}
      </DialogTitle>
      <DialogContent>
        <DialogContentText>{t('mediaBulk.deleteHelp')}</DialogContentText>
        <Box component="ul" sx={{ pl: 3, mb: 0 }}>
          {shown.map((media) => (
            <li key={media.id}>{media.title}</li>
          ))}
          {medias.length > shown.length && (
            <li>
              {t('mediaBulk.andMore', { count: medias.length - shown.length })}
            </li>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('mediaBulk.cancel')}</Button>
        <Button variant="contained" color="error" onClick={onConfirm}>
          {t('mediaBulk.deleteConfirm', { count: medias.length })}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
