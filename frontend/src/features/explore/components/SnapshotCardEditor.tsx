import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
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
  Link,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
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

interface SnapshotCardEditorProps {
  snapshotId: number;
  /** Taken down by an admin: the owner can't list it. */
  listingLocked?: boolean;
  /** Called once the snapshot was listed in Explore, or unlisted. */
  onListingChange?: () => void;
  /** Tells whether the fields hold edits that are not saved yet. */
  onDirtyChange?: (dirty: boolean) => void;
}

/**
 * A snapshot's Explore card: the owner's choice between "link only" and
 * "listed in Explore", what listing still needs (each item focuses its
 * field), the thumbnail and the fields shown publicly. Listing needs a
 * description, a thumbnail and the terms box.
 */
export const SnapshotCardEditor = ({
  snapshotId,
  listingLocked = false,
  onListingChange,
  onDirtyChange,
}: SnapshotCardEditorProps) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['snapshotCard', snapshotId], [snapshotId]);
  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => getSnapshotCard(snapshotId),
    retry: false,
  });
  // Filled at once when the card is already in the cache.
  const [form, setForm] = useState<Form | null>(() =>
    data ? toForm(data.card) : null,
  );
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [missing, setMissing] = useState<ListingRequirement[]>([]);
  const descriptionRef = useRef<HTMLInputElement | null>(null);
  const thumbnailRef = useRef<HTMLDivElement | null>(null);
  const termsRef = useRef<HTMLInputElement | null>(null);

  // Only when the saved fields change: a new thumbnail or listing keeps what
  // is typed (React Query keeps the same `card` object while it is equal).
  const savedCard = data?.card;
  useEffect(() => {
    if (savedCard) setForm(toForm(savedCard));
  }, [savedCard]);

  const edited = !!savedCard && !!form && !sameForm(form, toForm(savedCard));
  const reportDirty = useRef(onDirtyChange);
  useEffect(() => {
    reportDirty.current = onDirtyChange;
  });
  useEffect(() => {
    reportDirty.current?.(edited);
  }, [edited]);
  useEffect(() => () => reportDirty.current?.(false), []);

  if (isLoading || (data && !form)) return null;
  if (isError || !data || !form) {
    return <Alert severity="error">{t('explore_cardLoadFailed')}</Alert>;
  }

  const dirty = edited || data.defaulted.length > 0;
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
    const changed = await run(t('explore_listingFailed'), () =>
      setSnapshotListing(snapshotId, {
        listed,
        ...(listed ? { termsAccepted: termsOk } : {}),
      }),
    );
    if (changed) onListingChange?.();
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

  const focusRequirement = (requirement: ListingRequirement) => {
    const target = {
      description: descriptionRef,
      thumbnail: thumbnailRef,
      terms: termsRef,
    }[requirement].current;
    target?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    target?.focus();
  };

  const checklist: { key: ListingRequirement; done: boolean }[] = [
    { key: 'description', done: !!form.description.trim() },
    { key: 'thumbnail', done: data.hasThumbnail },
    { key: 'terms', done: termsOk },
  ];

  if (!data.exploreEnabled && !data.listed) {
    return (
      <Typography variant="body2" color="text.secondary">
        {t('explore_offForInstance')}
      </Typography>
    );
  }

  return (
    <Stack
      spacing={2}
      sx={{ width: '100%', minWidth: 0 }}
      data-testid="snapshot-card-editor"
    >
      <Typography variant="body2" color="text.secondary">
        {t('explore_cardHelp')}
      </Typography>
      {data.moderation === 'unlisted' && (
        <Alert severity="warning">{t('explore_moderated')}</Alert>
      )}
      {data.defaulted.length > 0 && (
        <Alert severity="info">{t('explore_prefilled')}</Alert>
      )}

      <ToggleButtonGroup
        exclusive
        size="small"
        color="primary"
        value={data.listed ? 'listed' : 'linkOnly'}
        onChange={(_e, value: 'listed' | 'linkOnly' | null) => {
          if (value) setListed(value === 'listed');
        }}
        disabled={busy || listingLocked}
        aria-label={t('explore_visibility')}
        sx={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}
      >
        <ToggleButton value="linkOnly">{t('explore_linkOnly')}</ToggleButton>
        <ToggleButton
          value="listed"
          disabled={
            busy ||
            listingLocked ||
            (!data.listed && (requirements.length > 0 || !data.exploreEnabled))
          }
        >
          {t('explore_listed')}
        </ToggleButton>
      </ToggleButtonGroup>
      {!data.listed && !listingLocked && (
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={{ xs: 0.5, sm: 2 }}
          useFlexGap
          sx={{ flexWrap: 'wrap', alignItems: { sm: 'center' } }}
          data-testid="listing-requirements"
        >
          <Typography variant="body2">{t('explore_toList')}</Typography>
          {checklist.map(({ key, done }) => (
            <Link
              key={key}
              component="button"
              type="button"
              variant="body2"
              color={done ? 'success.main' : 'error.main'}
              underline="hover"
              onClick={() => focusRequirement(key)}
              aria-label={t(
                done ? 'explore_checkDone' : 'explore_checkMissing',
                {
                  item: t(`explore_check_${key}`),
                },
              )}
              sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
            >
              {done ? (
                <CheckIcon fontSize="small" />
              ) : (
                <CloseIcon fontSize="small" />
              )}
              {t(`explore_check_${key}`)}
            </Link>
          ))}
        </Stack>
      )}
      {missing.length > 0 && (
        <Alert severity="error">
          {t('explore_needs')}{' '}
          {missing.map((r) => t(`explore_need_${r}`)).join(', ')}
        </Alert>
      )}

      <Stack
        spacing={1}
        ref={thumbnailRef}
        tabIndex={-1}
        sx={{ outline: 'none' }}
      >
        <Typography variant="subtitle2" component="h4">
          {t('explore_thumbnail')}
        </Typography>
        {!data.hasContent ? (
          <Alert severity="info">{t('explore_noContent')}</Alert>
        ) : (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <ThumbnailPreview path={data.thumbnailUrl} />
            <Stack spacing={1} sx={{ minWidth: 0 }}>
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
      </Stack>

      <Grid container spacing={2}>
        {TEXT_FIELDS.map(({ key, max, multiline }) => (
          <Grid key={key} size={{ xs: 12, sm: multiline ? 12 : 6 }}>
            <TextField
              fullWidth
              label={t(`explore_field_${key}`)}
              value={form[key]}
              multiline={multiline}
              minRows={multiline ? 3 : undefined}
              required={key === 'description' && data.listed}
              inputRef={key === 'description' ? descriptionRef : undefined}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
              slotProps={{ htmlInput: { maxLength: max } }}
            />
          </Grid>
        ))}
        <Grid size={12}>
          <TextField
            fullWidth
            label={t('explore_field_tags')}
            helperText={t('explore_tagsHelp')}
            value={form.tags}
            onChange={(e) => setForm({ ...form, tags: e.target.value })}
          />
        </Grid>
      </Grid>
      {data.exploreEnabled && (
        <FormControlLabel
          control={
            <Checkbox
              checked={termsOk}
              disabled={!!data.termsAcceptedAt || busy}
              onChange={(e) => setTerms(e.target.checked)}
              slotProps={{ input: { ref: termsRef } }}
            />
          }
          label={t('explore_terms')}
        />
      )}
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button variant="contained" onClick={save} disabled={busy || !dirty}>
          {t('explore_saveCard')}
        </Button>
      </Box>
    </Stack>
  );
};
