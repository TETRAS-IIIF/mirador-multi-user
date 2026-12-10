import { useTranslation } from 'react-i18next';
import Select from '@mui/material/Select';
import MenuItem from '@mui/material/MenuItem';
import { useEffect, useState } from 'react';
import { loadLanguage } from './loadLanguage.ts';
import { SelectChangeEvent } from '@mui/material';
import { availableLanguages } from './i18n.ts';
import { updatePreferredLanguage } from './api/updatePreferredLanguage.ts';
import { toastError } from '../../utils/toastError.tsx';

interface LanguageSelectorProps {
  userId: number;
}

const LanguageSelector = ({ userId }: LanguageSelectorProps) => {
  const { i18n, t } = useTranslation();
  const [language, setLanguage] = useState(i18n.language);

  useEffect(() => {
    setLanguage(i18n.language);
  }, [i18n.language]);

  const handleChange = async (event: SelectChangeEvent<string>) => {
    const selectedLanguage = event.target.value;
    setLanguage(selectedLanguage);
    await loadLanguage(selectedLanguage);
    await saveLanguage(selectedLanguage);
  };

  // The language is already applied here; only saving it for the next
  // visits failed. The session is kept: only the toast's "Sign in again"
  // (on a 401) signs the user out.
  const saveLanguage = async (selectedLanguage: string) => {
    try {
      await updatePreferredLanguage(userId, selectedLanguage);
    } catch (error) {
      console.error('Failed to save the language', error);
      toastError(t, {
        what: t('languageSaveFailed'),
        error,
        retry: () => saveLanguage(selectedLanguage),
        id: 'language-save',
      });
    }
  };

  return (
    <Select
      value={language}
      onChange={handleChange}
      displayEmpty
      inputProps={{ 'aria-label': 'Select language' }}
    >
      {availableLanguages.map((lang) => (
        <MenuItem key={lang.code} value={lang.code}>
          {lang.label}
        </MenuItem>
      ))}
    </Select>
  );
};

export default LanguageSelector;
