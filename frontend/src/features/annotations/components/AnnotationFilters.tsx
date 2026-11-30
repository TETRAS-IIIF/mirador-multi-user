import {
  Box,
  Chip,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Switch,
  TextField,
} from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import dayjs from 'dayjs';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { MultiSelectFilter } from './MultiSelectFilter.tsx';
import { AnnotationSearchFilters } from '../hooks/useAnnotationSearch.ts';
import { AnnotationFacets } from '../../mirador/api/annotationApi.ts';
import { Project } from '../../projects/types/types.ts';

interface AnnotationFiltersProps {
  filters: AnnotationSearchFilters;
  onChange: (patch: Partial<AnnotationSearchFilters>) => void;
  activeFilterCount: number;
  onResetFilters: () => void;
  facets?: AnnotationFacets;
  userProjects: Project[];
}

export const AnnotationFilters = ({
  filters,
  onChange,
  activeFilterCount,
  onResetFilters,
  facets,
  userProjects,
}: AnnotationFiltersProps) => {
  const { t } = useTranslation();

  const projectTitles = useMemo(
    () => new Map(userProjects.map((p) => [String(p.id), p.title])),
    [userProjects],
  );

  const batchLabels = useMemo(
    () =>
      new Map(
        (facets?.batches ?? []).map((b) => [
          String(b.id),
          [
            `#${b.id}`,
            b.kind,
            b.model,
            dayjs(b.createdAt).format('L'),
            projectTitles.get(String(b.projectId)),
          ]
            .filter(Boolean)
            .join(' · '),
        ]),
      ),
    [facets, projectTitles],
  );

  return (
    <Paper sx={{ p: 2, mb: 2 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            flexWrap: 'wrap',
          }}
        >
          <TextField
            label={t('annotations.search')}
            variant="outlined"
            size="small"
            value={filters.q}
            onChange={(e) => onChange({ q: e.target.value })}
            sx={{ width: 300 }}
          />
          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel id="annotation-status-filter">
              {t('annotations.filterByStatus')}
            </InputLabel>
            <Select
              labelId="annotation-status-filter"
              label={t('annotations.filterByStatus')}
              value={filters.status}
              onChange={(e) =>
                onChange({
                  status: e.target.value as AnnotationSearchFilters['status'],
                })
              }
            >
              <MenuItem value="">{t('annotations.all')}</MenuItem>
              <MenuItem value="draft">
                {t('annotations.statusDraft')}
                {facets?.drafts ? ` (${facets.drafts})` : ''}
              </MenuItem>
              <MenuItem value="published">
                {t('annotations.statusPublished')}
              </MenuItem>
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 150 }}>
            <InputLabel id="annotation-origin-filter">
              {t('annotations.filterByOrigin')}
            </InputLabel>
            <Select
              labelId="annotation-origin-filter"
              label={t('annotations.filterByOrigin')}
              value={filters.origin}
              onChange={(e) =>
                onChange({
                  origin: e.target.value as AnnotationSearchFilters['origin'],
                })
              }
            >
              <MenuItem value="">{t('annotations.all')}</MenuItem>
              <MenuItem value="human">{t('annotations.originHuman')}</MenuItem>
              <MenuItem value="ai">{t('annotations.originAi')}</MenuItem>
            </Select>
          </FormControl>
          <FormControlLabel
            control={
              <Switch
                checked={filters.uncertain}
                onChange={(e) => onChange({ uncertain: e.target.checked })}
              />
            }
            label={t('annotations.uncertainOnly')}
          />
          {activeFilterCount > 0 && (
            <Chip
              label={`${activeFilterCount} ${t('annotations.activeFilters')}`}
              onDelete={onResetFilters}
              color="primary"
              size="small"
            />
          )}
        </Box>

        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'flex-start',
            gap: 2,
          }}
        >
          <MultiSelectFilter
            options={userProjects.map((p) => String(p.id))}
            value={filters.projectIds}
            onChange={(projectIds) => onChange({ projectIds })}
            label={t('annotations.filterByProject')}
            getLabel={(id) => projectTitles.get(id) ?? id}
          />
          <MultiSelectFilter
            options={facets?.creators ?? []}
            value={filters.creators}
            onChange={(creators) => onChange({ creators })}
            label={t('annotations.filterByCreator')}
          />
          <MultiSelectFilter
            options={facets?.tags ?? []}
            value={filters.tags}
            onChange={(tags) => onChange({ tags })}
            label={t('annotations.filterByTag')}
          />
          <MultiSelectFilter
            options={facets?.canvases ?? []}
            value={filters.canvases}
            onChange={(canvases) => onChange({ canvases })}
            label={t('annotations.filterByCanvasId')}
          />
          {(facets?.batches.length ?? 0) > 0 && (
            <MultiSelectFilter
              options={(facets?.batches ?? []).map((b) => String(b.id))}
              value={filters.batchIds}
              onChange={(batchIds) => onChange({ batchIds })}
              label={t('annotations.filterByBatch')}
              getLabel={(id) => batchLabels.get(id) ?? `#${id}`}
            />
          )}
          <LocalizationProvider dateAdapter={AdapterDayjs}>
            <DatePicker
              label={t('annotations.filterDateFrom')}
              value={filters.dateFrom}
              onChange={(dateFrom) => onChange({ dateFrom })}
              slotProps={{ textField: { size: 'small' } }}
            />
            <DatePicker
              label={t('annotations.filterDateTo')}
              value={filters.dateTo}
              onChange={(dateTo) => onChange({ dateTo })}
              slotProps={{ textField: { size: 'small' } }}
            />
          </LocalizationProvider>
        </Box>
      </Box>
    </Paper>
  );
};
