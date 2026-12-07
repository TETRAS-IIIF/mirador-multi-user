import { useTranslation } from 'react-i18next';
import FormControl from '@mui/material/FormControl';
import Select, { SelectChangeEvent } from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import { useState } from 'react';
import { ITEM_RIGHTS } from '../utils/mmu_types.ts';

export interface SelectorProps {
  value: string;
  /** Resolving to false (change refused) puts the previous value back. */
  onChange?: (event: SelectChangeEvent) => unknown;
  rights: ITEM_RIGHTS[];
}

export const Selector = ({
  value = ITEM_RIGHTS.READER,
  onChange,
  rights,
}: SelectorProps) => {
  const { t } = useTranslation();
  const [localValue, setLocalValue] = useState(value);

  const handleLocalChange = async (event: SelectChangeEvent<string>) => {
    const newValue = event.target.value;
    const previous = localValue;
    setLocalValue(newValue);
    if (onChange && (await onChange(event)) === false) {
      setLocalValue(previous);
    }
  };
  return (
    <FormControl sx={{ width: 120, mb: 1 }} size="small">
      <Select
        value={localValue}
        onChange={handleLocalChange}
        renderValue={() => t(localValue)}
      >
        {Object.values(rights).map((item) => (
          <MenuItem key={item} value={item}>
            {t(item)}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
};
