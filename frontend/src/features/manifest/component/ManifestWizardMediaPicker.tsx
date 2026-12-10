import { useMemo, useState } from 'react';
import {
  Box,
  Button,
  Checkbox,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import DriveFolderUploadIcon from '@mui/icons-material/DriveFolderUpload';
import AddLinkIcon from '@mui/icons-material/AddLink';
import { Media } from '../../media/types/types.ts';
import { thumbnailOf } from '../../media/utils/mediaThumbnail.ts';
import { matchesSearch } from '../../library/libraryUtils.ts';
import { LibrarySearch } from '../../library/LibraryParts.tsx';
import { canBeOnCanvas } from '../utils/mediaToCanvas.ts';
import type { CanvasListT } from './CanvasListEditor.tsx';

/** How many media are shown at first, and added by "Show more". */
const PAGE = 60;

interface ManifestWizardMediaPickerProps {
  t: CanvasListT;
  medias: Media[];
  /** Ids of the library media already on a canvas. */
  selectedIds: Set<number>;
  onToggle: (media: Media) => void;
  onAddUrl: (url: string) => void;
  /** Upload buttons; absent when uploads are not available here. */
  upload?: {
    isUploading: boolean;
    openFilePicker: () => void;
    openFolderPicker: () => void;
  };
}

/**
 * Step 1 of the manifest wizard: pick media in the library (images and
 * videos), upload files or a folder, or paste the URL of an external media.
 */
export const ManifestWizardMediaPicker = ({
  t,
  medias,
  selectedIds,
  onToggle,
  onAddUrl,
  upload,
}: ManifestWizardMediaPickerProps) => {
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [url, setUrl] = useState('');

  const usable = useMemo(
    () =>
      medias.filter(
        (media) => canBeOnCanvas(media) && matchesSearch(media.title, search),
      ),
    [medias, search],
  );

  const addUrl = () => {
    const value = url.trim();
    if (!value) return;
    onAddUrl(value);
    setUrl('');
  };

  return (
    <Stack spacing={2}>
      {upload && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="subtitle1" component="h3" gutterBottom>
            {t('manifestWizard.uploadTitle')}
          </Typography>
          <Typography variant="body2" color="text.secondary" gutterBottom>
            {t('manifestWizard.uploadHelp')}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
            <Button
              variant="outlined"
              startIcon={<UploadFileIcon />}
              onClick={upload.openFilePicker}
              disabled={upload.isUploading}
            >
              {t('library.uploadFiles')}
            </Button>
            <Button
              variant="outlined"
              startIcon={<DriveFolderUploadIcon />}
              onClick={upload.openFolderPicker}
              disabled={upload.isUploading}
            >
              {t('library.uploadFolder')}
            </Button>
          </Stack>
        </Paper>
      )}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography variant="subtitle1" component="h3" gutterBottom>
          {t('manifestWizard.libraryTitle')}
        </Typography>
        <Stack spacing={1}>
          <LibrarySearch
            placeholder={t('library.searchMedia')}
            value={search}
            onChange={(value) => {
              setSearch(value);
              setShown(PAGE);
            }}
          />
          {usable.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {medias.length === 0
                ? t('manifestWizard.libraryEmpty')
                : t('noMatchingMediaFilter')}
            </Typography>
          ) : (
            <Box
              data-testid="wizard-media-grid"
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                gap: 1,
              }}
            >
              {usable.slice(0, shown).map((media) => {
                const checked = selectedIds.has(media.id);
                return (
                  <Box
                    key={media.id}
                    component="label"
                    data-testid="wizard-media-item"
                    sx={{
                      display: 'block',
                      border: 2,
                      borderColor: checked ? 'primary.main' : 'divider',
                      borderRadius: 1,
                      overflow: 'hidden',
                      cursor: 'pointer',
                      position: 'relative',
                      bgcolor: 'background.paper',
                    }}
                  >
                    <Box
                      component="img"
                      src={thumbnailOf(media)}
                      alt=""
                      loading="lazy"
                      sx={{
                        width: '100%',
                        aspectRatio: '1 / 1',
                        objectFit: 'cover',
                        display: 'block',
                        bgcolor: 'grey.200',
                      }}
                    />
                    <Checkbox
                      checked={checked}
                      onChange={() => onToggle(media)}
                      slotProps={{ input: { 'aria-label': media.title } }}
                      sx={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        bgcolor: 'rgba(255,255,255,0.8)',
                        '&:hover': { bgcolor: 'rgba(255,255,255,0.95)' },
                      }}
                    />
                    <Typography
                      variant="caption"
                      component="p"
                      noWrap
                      title={media.title}
                      sx={{ px: 0.75, py: 0.5 }}
                    >
                      {media.title}
                    </Typography>
                  </Box>
                );
              })}
            </Box>
          )}
          {shown < usable.length && (
            <Box>
              <Button onClick={() => setShown((n) => n + PAGE)}>
                {t('manifestWizard.showMore')}
              </Button>
            </Box>
          )}
        </Stack>
      </Paper>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography variant="subtitle1" component="h3" gutterBottom>
          {t('manifestWizard.urlTitle')}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <TextField
            size="small"
            fullWidth
            label={t('manifestWizard.urlLabel')}
            placeholder="https://"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                addUrl();
              }
            }}
          />
          <Button
            variant="outlined"
            startIcon={<AddLinkIcon />}
            onClick={addUrl}
            disabled={!url.trim()}
          >
            {t('manifestWizard.addUrl')}
          </Button>
        </Stack>
      </Paper>
    </Stack>
  );
};
