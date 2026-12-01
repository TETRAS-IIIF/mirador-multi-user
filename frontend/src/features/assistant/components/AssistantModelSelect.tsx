import { MenuItem, Select, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { AssistantModel } from '../api.ts';

interface AssistantModelSelectProps {
  models: AssistantModel[];
  model: string;
  disabled: boolean;
  onChange: (id: string) => void;
}

/** Model picker of the panel header, with each model's cost tier. */
export function AssistantModelSelect({
  models,
  model,
  disabled,
  onChange,
}: AssistantModelSelectProps) {
  const { t } = useTranslation();
  return (
    <Select
      size="small"
      variant="standard"
      disableUnderline
      value={model}
      disabled={disabled}
      onChange={(e) => onChange(String(e.target.value))}
      inputProps={{ 'aria-label': t('assistant.model') }}
      data-testid="assistant-model"
      sx={{ mr: 0.5, fontSize: 14 }}
    >
      {models.map((m) => (
        <MenuItem key={m.id} value={m.id}>
          {m.label}
          <Typography
            component="span"
            variant="caption"
            color="text.secondary"
            sx={{ ml: 1 }}
          >
            {'$'.repeat(m.costTier)}
          </Typography>
        </MenuItem>
      ))}
    </Select>
  );
}
