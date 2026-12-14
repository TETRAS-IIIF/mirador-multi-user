import {
  Box,
  Button,
  Chip,
  Collapse,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Switch,
  TextField,
  Tooltip,
} from '@mui/material';
import FilterListIcon from '@mui/icons-material/FilterList';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MultiSelectFilter } from './MultiSelectFilter.tsx';
import {
  AnnotationSearchFilters,
  ConfidenceChoice,
} from '../hooks/useAnnotationSearch.ts';
import { AnnotationFacets } from '../../mirador/api/annotationApi.ts';
import { Project } from '../../projects/types/types.ts';
import { canvasFallbackName } from '../regionPreview.ts';
import { batchLabel } from '../../assistant/batchLabel.ts';

/** localStorage key: whether the full filter panel is unfolded. */
export const FILTERS_OPEN_KEY = 'mmu.annotations.filtersOpen';

const readFiltersOpen = (): boolean => {
  try {
    return localStorage.getItem(FILTERS_OPEN_KEY) === 'true';
  } catch {
    return false;
  }
};

const saveFiltersOpen = (open: boolean) => {
  try {
    localStorage.setItem(FILTERS_OPEN_KEY, String(open));
  } catch {
    // Private window or blocked storage: the choice is not remembered.
  }
};

const CONFIDENCE_LABELS: Record<Exclude<ConfidenceChoice, ''>, string> = {
  check: 'annotations.confidenceCheck',
  confident: 'annotations.confidenceConfident',
  unrated: 'annotations.confidenceUnrated',
};

interface FilterChip {
  key: string;
  label: string;
  /** Full text, when the label is shortened. */
  title?: string;
  onDelete: () => void;
}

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
          batchLabel(b, t, [b.model, projectTitles.get(String(b.projectId))]),
        ]),
      ),
    [facets, projectTitles, t],
  );

  // Folded by default: the search field and the active filters as chips.
  const [open, setOpen] = useState(readFiltersOpen);
  const toggleOpen = () => {
    setOpen(!open);
    saveFiltersOpen(!open);
  };

  const chips = useMemo(() => {
    const list: FilterChip[] = [];
    const many = (
      field: 'projectIds' | 'creators' | 'tags' | 'canvases' | 'batchIds',
      nameKey: string,
      getLabel: (value: string) => string,
      getTitle?: (value: string) => string,
    ) => {
      for (const value of filters[field]) {
        list.push({
          key: `${field}:${value}`,
          label: `${t(nameKey)}: ${getLabel(value)}`,
          title: getTitle?.(value),
          onDelete: () =>
            onChange({ [field]: filters[field].filter((v) => v !== value) }),
        });
      }
    };
    if (filters.status) {
      list.push({
        key: 'status',
        label: `${t('annotations.filterByStatus')}: ${t(
          filters.status === 'draft'
            ? 'annotations.statusDraft'
            : 'annotations.statusPublished',
        )}`,
        onDelete: () => onChange({ status: '' }),
      });
    }
    if (filters.origin) {
      list.push({
        key: 'origin',
        label: `${t('annotations.filterByOrigin')}: ${t(
          filters.origin === 'ai'
            ? 'annotations.originAi'
            : 'annotations.originHuman',
        )}`,
        onDelete: () => onChange({ origin: '' }),
      });
    }
    if (filters.confidence) {
      list.push({
        key: 'confidence',
        label: `${t('annotations.filterByConfidence')}: ${t(
          CONFIDENCE_LABELS[filters.confidence],
        )}`,
        onDelete: () => onChange({ confidence: '' }),
      });
    }
    if (filters.uncertain) {
      list.push({
        key: 'uncertain',
        label: t('annotations.uncertainOnly'),
        onDelete: () => onChange({ uncertain: false }),
      });
    }
    if (filters.hasSources) {
      list.push({
        key: 'hasSources',
        label: t('annotations.sources.filter'),
        onDelete: () => onChange({ hasSources: false }),
      });
    }
    many(
      'projectIds',
      'annotations.filterChips.project',
      (id) => projectTitles.get(id) ?? `#${id}`,
    );
    many('creators', 'annotations.filterChips.creator', (c) => c);
    many('tags', 'annotations.filterChips.tag', (tag) => tag);
    many(
      'canvases',
      'annotations.filterChips.canvas',
      canvasFallbackName,
      (id) => id,
    );
    many(
      'batchIds',
      'annotations.filterChips.batch',
      (id) => `#${id}`,
      (id) => batchLabels.get(id) ?? `#${id}`,
    );
    if (filters.dateFrom) {
      list.push({
        key: 'dateFrom',
        label: `${t('annotations.filterChips.from')}: ${filters.dateFrom.format('L')}`,
        onDelete: () => onChange({ dateFrom: null }),
      });
    }
    if (filters.dateTo) {
      list.push({
        key: 'dateTo',
        label: `${t('annotations.filterChips.to')}: ${filters.dateTo.format('L')}`,
        onDelete: () => onChange({ dateTo: null }),
      });
    }
    return list;
  }, [filters, onChange, projectTitles, batchLabels, t]);

  return (
    <Paper sx={{ px: 2, py: 1, mb: 1 }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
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
        <Button
          size="small"
          startIcon={<FilterListIcon />}
          endIcon={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
          onClick={toggleOpen}
          aria-expanded={open}
          aria-controls="annotation-filters-panel"
          data-testid="annotation-filters-toggle"
        >
          {t(
            open
              ? 'annotations.filterChips.hide'
              : 'annotations.filterChips.show',
          )}
        </Button>
        {!open &&
          chips.map((chip) => (
            <Tooltip key={chip.key} title={chip.title ?? ''}>
              <Chip
                label={chip.label}
                onDelete={chip.onDelete}
                size="small"
                variant="outlined"
                data-testid="annotation-filter-chip"
                sx={{ maxWidth: 260 }}
              />
            </Tooltip>
          ))}
        {activeFilterCount > 0 && (
          <Chip
            label={`${activeFilterCount} ${t('annotations.activeFilters')}`}
            onDelete={onResetFilters}
            color="primary"
            size="small"
          />
        )}
      </Box>

      <Collapse in={open} unmountOnExit>
        <Box
          id="annotation-filters-panel"
          sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 2 }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              flexWrap: 'wrap',
            }}
          >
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
                <MenuItem value="human">
                  {t('annotations.originHuman')}
                </MenuItem>
                <MenuItem value="ai">{t('annotations.originAi')}</MenuItem>
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 170 }}>
              <InputLabel id="annotation-confidence-filter">
                {t('annotations.filterByConfidence')}
              </InputLabel>
              <Select
                labelId="annotation-confidence-filter"
                label={t('annotations.filterByConfidence')}
                value={filters.confidence}
                data-testid="annotation-confidence-filter"
                onChange={(e) =>
                  onChange({ confidence: e.target.value as ConfidenceChoice })
                }
              >
                <MenuItem value="">{t('annotations.all')}</MenuItem>
                <MenuItem value="check">
                  {t('annotations.confidenceCheck')}
                  {facets?.checkCarefullyDrafts
                    ? ` (${facets.checkCarefullyDrafts})`
                    : ''}
                </MenuItem>
                <MenuItem value="confident">
                  {t('annotations.confidenceConfident')}
                  {facets?.confidentDrafts
                    ? ` (${facets.confidentDrafts})`
                    : ''}
                </MenuItem>
                <MenuItem value="unrated">
                  {t('annotations.confidenceUnrated')}
                </MenuItem>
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
            <FormControlLabel
              control={
                <Switch
                  checked={filters.hasSources}
                  onChange={(e) => onChange({ hasSources: e.target.checked })}
                />
              }
              label={t('annotations.sources.filter')}
            />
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
      </Collapse>
    </Paper>
  );
};
