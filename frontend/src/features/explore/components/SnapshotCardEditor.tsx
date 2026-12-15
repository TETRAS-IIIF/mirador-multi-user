import { ChangeEvent, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Checkbox,
  FormControlLabel,
  Grid,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import toast from 'react-hot-toast';
import { toastError } from '../../../utils/toastError.tsx';
import {
  CardFields,
  ExploreApiError,
  fetchOwnerThumbnail,
  getSnapshotCard,
  ListingRequirement,
  setSnapshotListing,
  setSnapshotThumbnailFromUrl,
  SnapshotCardView,
  updateSnapshotCard,
  uploadSnapshotThumbnail,
} from '../api/exploreApi.ts';

type CardTextKey = Exclude<keyof CardFields, 'tags'>;
type Form = Record<CardTextKey, string> & { tags: string };

const TEXT_FIELDS: { key: CardTextKey; max: number; multiline?: boolean }[] = [
  { key: 'description', max: 5000, multiline: true },
  { key: 'authorName', max: 255 },
  { key: 'period', max: 255 },
  { key: 'institution', max: 255 },
  { key: 'rights', max: 512 },
];

const toForm = (card: CardFields): Form => ({
  description: card.description ?? '',
  authorName: card.authorName ?? '',
  period: card.period ?? '',
  institution: card.institution ?? '',
  rights: card.rights ?? '',
  tags: (card.tags ?? []).join(', '),
});

const fromForm = (form: Form): CardFields => ({
  description: form.description.trim() || null,
  authorName: form.authorName.trim() || null,
  period: form.period.trim() || null,
  institution: form.institution.trim() || null,
  rights: form.rights.trim() || null,
  tags: form.tags
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean),
});

const sameForm = (a: Form, b: Form) =>
  (Object.keys(a) as (keyof Form)[]).every((k) => a[k] === b[k]);

/** The owner's preview of the stored thumbnail (needs the token). */
const ThumbnailPreview = ({ path }: { path: string | null }) => {
  const { t } = useTranslation();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!path) {
      setSrc(null);
      return;
    }
    let url: string | null = null;
    let cancelled = false;
    fetchOwnerThumbnail(path)
      .then((objectUrl) => {
        url = objectUrl;
        if (!cancelled) setSrc(objectUrl);
      })
      .catch(() => setSrc(null));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  return (
    <Box
      sx={{
        width: 200,
        height: 140,
        bgcolor: 'grey.200',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 1,
        overflow: 'hidden',
      }}
    >
      {src ? (
        <img
          src={src}
          alt={t('explore_thumbnailCurrent')}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      ) : (
        <Typography variant="caption" color="text.secondary">
          {t('explore_noThumbnail')}
        </Typography>
      )}
    </Box>
  );
};

/**
 * A snapshot's Explore card: the fields shown publicly, the thumbnail, and
 * the owner's choice between "link only" and "listed in Explore". Listing
 * needs a description, a thumbnail and the terms box.
 */
export const SnapshotCardEditor = ({ snapshotId }: { snapshotId: number }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['snapshotCard', snapshotId], [snapshotId]);
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => getSnapshotCard(snapshotId),
    retry: false,
  });
  const [form, setForm] = useState<Form | null>(null);
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<ListingRequirement[]>([]);

  useEffect(() => {
    if (data) setForm(toForm(data.card));
  }, [data]);

  if (isLoading) return null;
  if (isError || !data || !form) {
    return <Alert severity="error">{t('explore_cardLoadFailed')}</Alert>;
  }

  const saved = toForm(data.card);
  const dirty = !sameForm(form, saved) || data.defaulted.length > 0;
  const termsOk = !!data.termsAcceptedAt || terms;
  const requirements: ListingRequirement[] = [];
  if (!form.description.trim()) requirements.push('description');
  if (!data.hasThumbnail) requirements.push('thumbnail');
  if (!termsOk) requirements.push('terms');

  const apply = (view: SnapshotCardView) => {
    queryClient.setQueryData(queryKey, view);
  };

  const run = async (
    what: string,
    action: () => Promise<SnapshotCardView>,
    success?: string,
  ) => {
    setBusy(true);
    try {
      apply(await action());
      setMissing([]);
      if (success) toast.success(success);
      return true;
    } catch (error) {
      if (error instanceof ExploreApiError && error.missing.length) {
        setMissing(error.missing);
      } else {
        toastError(t, { what, error, inputKept: true });
      }
      return false;
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    run(
      t('explore_saveFailed'),
      () => updateSnapshotCard(snapshotId, fromForm(form)),
      t('explore_saved'),
    );

  const setListed = async (listed: boolean) => {
    if (listed && dirty && !(await save())) return;
    await run(t('explore_listingFailed'), () =>
      setSnapshotListing(snapshotId, {
        listed,
        ...(listed ? { termsAccepted: termsOk } : {}),
      }),
    );
  };

  const onUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await run(t('explore_thumbnailFailed'), () =>
      uploadSnapshotThumbnail(snapshotId, file),
    );
  };

  const pickCandidate = (url: string) =>
    run(t('explore_thumbnailFailed'), () =>
      setSnapshotThumbnailFromUrl(snapshotId, url),
    );

  return (
    <Stack
      spacing={2}
      sx={{ width: '100%' }}
      data-testid="snapshot-card-editor"
    >
      <Typography variant="h6" component="h3">
        {t('explore_cardTitle')}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {t('explore_cardHelp')}
      </Typography>
      {data.moderation !== 'ok' && (
        <Alert severity="warning">{t('explore_moderated')}</Alert>
      )}
      {data.defaulted.length > 0 && (
        <Alert severity="info">{t('explore_prefilled')}</Alert>
      )}

      <Grid container spacing={2}>
        {TEXT_FIELDS.map(({ key, max, multiline }) => (
          <Grid key={key} size={{ xs: 12, md: multiline ? 12 : 6 }}>
            <TextField
              fullWidth
              label={t(`explore_field_${key}`)}
              value={form[key]}
              multiline={multiline}
              minRows={multiline ? 3 : undefined}
              required={key === 'description' && data.listed}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
              slotProps={{ htmlInput: { maxLength: max } }}
            />
          </Grid>
        ))}
        <Grid size={{ xs: 12, md: 6 }}>
          <TextField
            fullWidth
            label={t('explore_field_tags')}
            helperText={t('explore_tagsHelp')}
            value={form.tags}
            onChange={(e) => setForm({ ...form, tags: e.target.value })}
          />
        </Grid>
      </Grid>
      <Box>
        <Button variant="contained" onClick={save} disabled={busy || !dirty}>
          {t('explore_saveCard')}
        </Button>
      </Box>

      <Typography variant="subtitle1" component="h4">
        {t('explore_thumbnail')}
      </Typography>
      {!data.hasContent ? (
        <Alert severity="info">{t('explore_noContent')}</Alert>
      ) : (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <ThumbnailPreview path={data.thumbnailUrl} />
          <Stack spacing={1}>
            {data.thumbnailCandidates.length > 0 && (
              <>
                <Typography variant="body2">
                  {t('explore_thumbnailPick')}
                </Typography>
                <Stack
                  direction="row"
                  spacing={1}
                  useFlexGap
                  sx={{ flexWrap: 'wrap' }}
                >
                  {data.thumbnailCandidates.map((url, i) => (
                    <ButtonBase
                      key={url}
                      onClick={() => pickCandidate(url)}
                      disabled={busy}
                      aria-label={t('explore_thumbnailUse', { n: i + 1 })}
                      sx={{ borderRadius: 1, overflow: 'hidden' }}
                    >
                      <img
                        src={url}
                        alt=""
                        loading="lazy"
                        style={{ width: 80, height: 60, objectFit: 'cover' }}
                      />
                    </ButtonBase>
                  ))}
                </Stack>
              </>
            )}
            <Box>
              <Button variant="outlined" component="label" disabled={busy}>
                {t('explore_thumbnailUpload')}
                <input
                  hidden
                  type="file"
                  accept="image/*"
                  onChange={onUpload}
                  data-testid="thumbnail-upload"
                />
              </Button>
            </Box>
          </Stack>
        </Stack>
      )}

      <Typography variant="subtitle1" component="h4">
        {t('explore_visibility')}
      </Typography>
      {!data.exploreEnabled && !data.listed ? (
        <Typography variant="body2" color="text.secondary">
          {t('explore_offForInstance')}
        </Typography>
      ) : (
        <>
          <FormControlLabel
            control={
              <Checkbox
                checked={termsOk}
                disabled={!!data.termsAcceptedAt || busy}
                onChange={(e) => setTerms(e.target.checked)}
              />
            }
            label={t('explore_terms')}
          />
          <FormControlLabel
            control={
              <Switch
                checked={data.listed}
                disabled={
                  busy ||
                  (!data.listed &&
                    (requirements.length > 0 || !data.exploreEnabled))
                }
                onChange={(e) => setListed(e.target.checked)}
              />
            }
            label={data.listed ? t('explore_listed') : t('explore_linkOnly')}
          />
          {!data.listed && requirements.length > 0 && (
            <Alert severity="info" data-testid="listing-requirements">
              {t('explore_needs')}
              <ul style={{ margin: 0 }}>
                {requirements.map((r) => (
                  <li key={r}>{t(`explore_need_${r}`)}</li>
                ))}
              </ul>
            </Alert>
          )}
          {missing.length > 0 && (
            <Alert severity="error">
              {t('explore_needs')}{' '}
              {missing.map((r) => t(`explore_need_${r}`)).join(', ')}
            </Alert>
          )}
        </>
      )}
    </Stack>
  );
};
