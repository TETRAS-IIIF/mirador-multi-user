import {
  Chip,
  Link,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import { useTranslation } from 'react-i18next';
import { isValidUrl, SettingKeys } from '../../../utils/utils.ts';

/** What the backend measures; every other setting comes from its .env file. */
const INSTANCE_INFO: string[] = [
  SettingKeys.LAST_STARTING_TIME,
  SettingKeys.LAST_MIGRATION_NAME,
  SettingKeys.LAST_MIGRATION,
  SettingKeys.PENDING_MIGRATIONS,
  SettingKeys.UPLOAD_FOLDER_SIZE,
  SettingKeys.DB_SIZE,
];

/** Names of the LOG_LEVEL values, by number (see ENVIRONMENT.md). */
const LOG_LEVELS = ['ERROR', 'WARN', 'DEBUG', 'LOG', 'VERBOSE'];

/** Green when the database is up to date, else red with what is missing. */
const PendingMigrations = ({ names }: { names: string[] }) => {
  const { t } = useTranslation();
  if (names.length === 0) {
    return (
      <Chip
        size="small"
        color="success"
        icon={<CheckCircleIcon />}
        label={t('pending_migrations_none')}
      />
    );
  }
  return (
    <>
      <Chip
        size="small"
        color="error"
        icon={<ErrorIcon />}
        label={t('pending_migrations_some', { count: names.length })}
      />
      {names.map((name) => (
        <Typography key={name} variant="body2" sx={{ mt: 0.5 }}>
          {name}
        </Typography>
      ))}
    </>
  );
};

const SettingValue = ({ name, value }: { name: string; value: string }) => {
  const { t } = useTranslation();
  switch (name) {
    case SettingKeys.UPLOAD_FOLDER_SIZE:
    case SettingKeys.DB_SIZE:
      return value + ' ' + t('mb');
    case SettingKeys.IIIF_IMAGE_AUTH:
      return value === 'on'
        ? t('iiif_image_auth_on')
        : t('iiif_image_auth_off');
    case SettingKeys.PENDING_MIGRATIONS:
      return <PendingMigrations names={value ? value.split(', ') : []} />;
    case SettingKeys.BACKEND_LOG_LVL:
      return LOG_LEVELS[parseInt(value, 10)] ?? value;
  }
  if (name === SettingKeys.IIIF_IMAGE_SERVER && !value) {
    return t('iiif_image_server_none');
  }
  if (isValidUrl(value)) {
    return (
      <Link href={value} target="_blank" rel="noopener noreferrer">
        {value}
      </Link>
    );
  }
  return value;
};

interface ISettingsTableProps {
  title: string;
  hint?: string;
  settings: [string, string][];
}

const SettingsTable = ({ title, hint, settings }: ISettingsTableProps) => {
  const { t } = useTranslation();
  return (
    <TableContainer component={Paper}>
      <Typography variant="h6" sx={{ px: 2, pt: 2, pb: hint ? 0 : 2 }}>
        {title}
      </Typography>
      {hint && (
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ px: 2, pb: 2 }}
        >
          {hint}
        </Typography>
      )}
      <Table size="small" aria-label={title}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ width: '40%' }}>
              <strong>{t('key')}</strong>
            </TableCell>
            <TableCell>
              <strong>{t('value')}</strong>
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {settings.map(([key, value]) => (
            <TableRow key={key}>
              <TableCell>{t(key.toLowerCase())}</TableCell>
              <TableCell>
                <SettingValue name={key} value={value} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
};

interface IUnMutableSettingsProps {
  settings: [string, string][];
}

/** Read-only settings: the state of the instance, then its .env file. */
export const UnMutableSettingsViewer = ({
  settings,
}: IUnMutableSettingsProps) => {
  const { t } = useTranslation();
  const isInfo = ([key]: [string, string]) => INSTANCE_INFO.includes(key);

  return (
    <Stack spacing={3}>
      <SettingsTable
        title={t('instance_info')}
        settings={settings.filter(isInfo)}
      />
      <SettingsTable
        title={t('env_settings')}
        hint={t('env_settings_hint')}
        settings={settings.filter((setting) => !isInfo(setting))}
      />
    </Stack>
  );
};
