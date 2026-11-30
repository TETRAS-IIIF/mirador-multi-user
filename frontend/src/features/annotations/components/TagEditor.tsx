import { useState } from 'react';
import { Autocomplete, Box, Chip, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { tagsOfAnnotation } from '../tagEdit';
import { Annotation } from '../types';

interface TagEditorProps {
  anno: Annotation;
  /** Tags offered while typing (project tags, tags already used). */
  suggestions: string[];
  disabled?: boolean;
  onChange: (add: string[], remove: string[]) => void;
}

/** Tags of one annotation, removable, with a field to add one. */
export const TagEditor = ({
  anno,
  suggestions,
  disabled = false,
  onChange,
}: TagEditorProps) => {
  const { t } = useTranslation();
  const tags = tagsOfAnnotation(anno as unknown as Record<string, any>);
  const [input, setInput] = useState('');

  const add = (value: string | null) => {
    const tag = value?.trim();
    setInput('');
    if (tag && !tags.includes(tag)) onChange([tag], []);
  };

  return (
    <Box data-testid="tag-editor">
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
        {tags.map((tag) => (
          <Chip
            key={tag}
            label={tag}
            size="small"
            color="primary"
            variant="outlined"
            disabled={disabled}
            onDelete={() => onChange([], [tag])}
          />
        ))}
      </Box>
      <Autocomplete
        freeSolo
        size="small"
        options={suggestions.filter((s) => !tags.includes(s))}
        inputValue={input}
        onInputChange={(_, value, reason) => {
          if (reason !== 'reset') setInput(value);
        }}
        value={null}
        onChange={(_, value) => add(typeof value === 'string' ? value : null)}
        disabled={disabled}
        renderInput={(params) => (
          <TextField
            {...params}
            label={t('annotations.tagEdit.add')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && input.trim()) {
                e.preventDefault();
                add(input);
              }
            }}
          />
        )}
      />
    </Box>
  );
};
