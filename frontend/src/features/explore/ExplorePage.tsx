import { FormEvent, useEffect, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  CardMedia,
  Chip,
  Container,
  Grid,
  InputAdornment,
  Link,
  Pagination,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import dayjs from 'dayjs';
import { usePublishSettings } from '../../utils/customHooks/usePublishSettings.ts';
import { LoadingSpinner } from '../../components/elements/loadingSpinner.tsx';
import { backendUrl, ExploreCard, fetchExplore } from './api/exploreApi.ts';
import { ReportSnapshotButton } from '../moderation/components/ReportSnapshotButton.tsx';

const isHttpUrl = (value: string) => /^https?:\/\//i.test(value);

/** Public page of one published snapshot (unchanged shared URL). */
const snapshotPagePath = (hash: string) =>
  `/mirador/${encodeURIComponent(hash)}/workspace.json`;

const ExploreCardItem = ({
  card,
  onTag,
}: {
  card: ExploreCard;
  onTag: (tag: string) => void;
}) => {
  const { t, i18n } = useTranslation();
  const subtitle = [card.authorName, card.period, card.institution]
    .filter(Boolean)
    .join(' · ');
  return (
    <Card
      component="article"
      sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}
    >
      <CardActionArea
        component={RouterLink}
        to={snapshotPagePath(card.hash)}
        aria-label={t('explore_open', { title: card.title })}
      >
        <CardMedia
          component="img"
          height={180}
          image={backendUrl(card.thumbnailUrl)}
          alt=""
          loading="lazy"
          sx={{ objectFit: 'cover', bgcolor: 'grey.200' }}
        />
        <CardContent>
          <Typography variant="h6" component="h2" gutterBottom>
            {card.title}
          </Typography>
          {subtitle && (
            <Typography variant="body2" color="text.secondary" gutterBottom>
              {subtitle}
            </Typography>
          )}
          {card.description && (
            <Typography
              variant="body2"
              sx={{
                display: '-webkit-box',
                WebkitLineClamp: 4,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {card.description}
            </Typography>
          )}
        </CardContent>
      </CardActionArea>
      <Box sx={{ px: 2, pb: 2, mt: 'auto' }}>
        {card.tags.length > 0 && (
          <Stack
            direction="row"
            spacing={0.5}
            useFlexGap
            sx={{ flexWrap: 'wrap' }}
          >
            {card.tags.map((tag) => (
              <Chip
                key={tag}
                label={tag}
                size="small"
                onClick={() => onTag(tag)}
                aria-label={t('explore_filterByTag', { tag })}
              />
            ))}
          </Stack>
        )}
        <Typography
          variant="caption"
          color="text.secondary"
          component="p"
          sx={{ mt: 1 }}
        >
          {card.publishedAt &&
            t('explore_publishedOn', {
              date: dayjs(card.publishedAt).locale(i18n.language).format('LL'),
            })}
          {card.rights && (
            <>
              {' · '}
              {isHttpUrl(card.rights) ? (
                <Link
                  href={card.rights}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t('explore_rights')}
                </Link>
              ) : (
                card.rights
              )}
            </>
          )}
        </Typography>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 1 }}>
          <ReportSnapshotButton hash={card.hash} compact />
        </Box>
      </Box>
    </Card>
  );
};

/**
 * Explore (`/explore`): the public page of published snapshots, with
 * search, a tag filter and pages. Shown only while the instance has
 * Explore on; the state lives in the URL so a search can be shared.
 */
export const ExplorePage = () => {
  const { t } = useTranslation();
  const { exploreEnabled, isLoading: settingsLoading } = usePublishSettings();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const q = params.get('q') ?? '';
  const tag = params.get('tag') ?? '';
  const [draft, setDraft] = useState(q);

  useEffect(() => setDraft(q), [q]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['explore', page, q, tag],
    queryFn: () => fetchExplore({ page, q, tag }),
    enabled: exploreEnabled,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const update = (next: { page?: number; q?: string; tag?: string }) => {
    const merged = { page: String(next.page ?? 1), q, tag, ...next };
    const search = new URLSearchParams();
    if (merged.q) search.set('q', merged.q);
    if (merged.tag) search.set('tag', merged.tag);
    if (Number(merged.page) > 1) search.set('page', String(merged.page));
    setParams(search);
  };

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    update({ q: draft.trim(), page: 1 });
  };

  if (settingsLoading) return <LoadingSpinner />;

  const pageCount = data ? Math.ceil(data.total / data.pageSize) : 0;

  return (
    <Container maxWidth="lg" sx={{ py: 4 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ mb: 3, alignItems: { sm: 'center' } }}
      >
        <Box sx={{ flexGrow: 1 }}>
          <Typography variant="h4" component="h1">
            {t('explore_title')}
          </Typography>
          <Typography variant="body1" color="text.secondary">
            {t('explore_subtitle')}
          </Typography>
        </Box>
        <Button component={RouterLink} to="/" variant="outlined">
          {t('explore_backHome')}
        </Button>
      </Stack>

      {!exploreEnabled ? (
        <Alert severity="info" role="status">
          {t('explore_disabled')}
        </Alert>
      ) : (
        <>
          <Box
            component="form"
            onSubmit={onSearch}
            role="search"
            sx={{ mb: 2 }}
          >
            <TextField
              fullWidth
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={t('explore_searchPlaceholder')}
              slotProps={{
                htmlInput: {
                  'aria-label': t('explore_search'),
                  maxLength: 200,
                },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon />
                    </InputAdornment>
                  ),
                },
              }}
            />
          </Box>
          {tag && (
            <Box sx={{ mb: 2 }}>
              <Chip
                color="primary"
                label={t('explore_tagFilter', { tag })}
                onDelete={() => update({ tag: '', page: 1 })}
              />
            </Box>
          )}

          {isLoading && <LoadingSpinner />}
          {isError && <Alert severity="error">{t('explore_loadFailed')}</Alert>}
          {data && data.items.length === 0 && (
            <Typography color="text.secondary" role="status">
              {q || tag ? t('explore_noResults') : t('explore_empty')}
            </Typography>
          )}
          {data && data.items.length > 0 && (
            <>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                {t('explore_count', { count: data.total })}
              </Typography>
              <Grid container spacing={2}>
                {data.items.map((card) => (
                  <Grid key={card.hash} size={{ xs: 12, sm: 6, md: 4 }}>
                    <ExploreCardItem
                      card={card}
                      onTag={(value) => update({ tag: value, page: 1 })}
                    />
                  </Grid>
                ))}
              </Grid>
            </>
          )}
          {pageCount > 1 && (
            <Box sx={{ display: 'flex', justifyContent: 'center', mt: 3 }}>
              <Pagination
                count={pageCount}
                page={page}
                onChange={(_, value) => update({ page: value })}
              />
            </Box>
          )}
        </>
      )}
    </Container>
  );
};
