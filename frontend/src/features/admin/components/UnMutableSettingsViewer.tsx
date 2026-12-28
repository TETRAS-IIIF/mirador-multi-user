import {
  Chip,
  Grid,
  Paper,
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
import { SettingKeys } from '../../../utils/utils.ts';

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

interface IUnMutableSettingsProps {
  settings: [string, string][];
}

export const UnMutableSettingsViewer = ({
  settings,
}: IUnMutableSettingsProps) => {
  const { t } = useTranslation();

  const displayValue = (key: string, value: string) => {
    switch (key) {
      case SettingKeys.UPLOAD_FOLDER_SIZE:
      case SettingKeys.DB_SIZE:
        return value + ' ' + t('mb');
      case SettingKeys.IIIF_IMAGE_SERVER:
        return value || t('iiif_image_server_none');
      case SettingKeys.IIIF_IMAGE_AUTH:
        return value === 'on'
          ? t('iiif_image_auth_on')
          : t('iiif_image_auth_off');
      case SettingKeys.PENDING_MIGRATIONS:
        return <PendingMigrations names={value ? value.split(', ') : []} />;
      default:
        return value;
    }
  };

  return (
    <Grid container>
      <TableContainer component={Paper} sx={{ mt: 4 }}>
        <Typography variant="h6" sx={{ p: 2 }}>
          System Settings
        </Typography>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>
                <strong>Key</strong>
              </TableCell>
              <TableCell>
                <strong>Value</strong>
              </TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {settings.map(([key, value]) => (
              <TableRow key={key}>
                <TableCell>{t(key.toLowerCase())}</TableCell>
                <TableCell>{displayValue(key, value)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    </Grid>
  );
};
