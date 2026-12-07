import { useState } from 'react';
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material';
import UndoIcon from '@mui/icons-material/Undo';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import { useTranslation } from 'react-i18next';
import { AssistantSuggestion } from '../../assistant/components/AssistantSuggestion.tsx';
import {
  fieldForLabel,
  MetadataFormatField,
  MetadataValues,
  valueOf,
  withValue,
} from '../metadataValues.ts';

interface MetadataSuggestionsProps {
  suggestions: { label: string; value: string }[];
  /** Fields of the selected format. */
  fields: MetadataFormatField[] | undefined;
  /** Values of the form; undefined while they load. */
  values: MetadataValues | undefined;
  onChange: (values: MetadataValues) => void;
  onIgnore: (label: string) => void;
}

type Applied = { term: string; previous: string };

/**
 * Metadata suggested by the assistant, above the metadata form: "Apply"
 * fills one field, "Apply all" every field that matches. Each applied value
 * can be undone; nothing is saved until the form is.
 */
export const MetadataSuggestions = ({
  suggestions,
  fields,
  values,
  onChange,
  onIgnore,
}: MetadataSuggestionsProps) => {
  const { t } = useTranslation();
  const [applied, setApplied] = useState<Record<string, Applied>>({});

  const fieldOf = (label: string) =>
    values ? fieldForLabel(fields, label) : undefined;
  const pending = suggestions.filter((s) => !(s.label in applied));
  const applicable = pending.filter((s) => fieldOf(s.label));

  const apply = (list: { label: string; value: string }[]) => {
    let next = values ?? {};
    const done: Record<string, Applied> = {};
    for (const suggestion of list) {
      const field = fieldOf(suggestion.label);
      if (!field) continue;
      done[suggestion.label] = {
        term: field.term,
        previous: valueOf(next, field.term),
      };
      next = withValue(next, field.term, suggestion.value);
    }
    onChange(next);
    setApplied((prev) => ({ ...prev, ...done }));
  };

  const undo = (label: string) => {
    const entry = applied[label];
    if (!entry) return;
    onChange(withValue(values, entry.term, entry.previous));
    setApplied((prev) => {
      const next = { ...prev };
      delete next[label];
      return next;
    });
  };

  if (!suggestions.length) return null;
  return (
    <Box sx={{ width: '100%', mb: 1 }} data-testid="metadata-suggestions">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography variant="caption" color="text.secondary">
          {t('metadataSuggestions.help')}
        </Typography>
        {applicable.length > 1 && (
          <Tooltip
            describeChild
            title={t('metadataSuggestions.applyAllTooltip')}
          >
            <Button
              size="small"
              variant="contained"
              startIcon={<DoneAllIcon />}
              onClick={() => apply(applicable)}
              sx={{ flexShrink: 0 }}
            >
              {t('metadataSuggestions.applyAll', { count: applicable.length })}
            </Button>
          </Tooltip>
        )}
      </Stack>
      {suggestions.map((suggestion) => {
        const done = applied[suggestion.label];
        if (done) {
          return (
            <Stack
              key={suggestion.label}
              direction="row"
              spacing={1}
              sx={{ alignItems: 'center', mt: 0.5 }}
              data-testid="metadata-suggestion-applied"
            >
              <Typography variant="body2" color="text.secondary">
                {t('metadataSuggestions.applied', { label: suggestion.label })}
              </Typography>
              <Button
                size="small"
                startIcon={<UndoIcon />}
                onClick={() => undo(suggestion.label)}
              >
                {t('metadataSuggestions.undo')}
              </Button>
            </Stack>
          );
        }
        const field = fieldOf(suggestion.label);
        const current = field ? valueOf(values, field.term) : '';
        return (
          <Box key={suggestion.label}>
            <AssistantSuggestion
              label={field?.label || suggestion.label}
              suggested={suggestion.value}
              current={current || undefined}
              copyOnly={!field}
              acceptLabel={t('metadataSuggestions.apply')}
              rejectLabel={t('metadataSuggestions.ignore')}
              onAccept={() => apply([suggestion])}
              onReject={() => onIgnore(suggestion.label)}
            />
            {!field && values && (
              <Typography variant="caption" color="text.secondary">
                {t('metadataSuggestions.noField', { label: suggestion.label })}
              </Typography>
            )}
          </Box>
        );
      })}
    </Box>
  );
};
