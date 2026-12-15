import {
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { SettingsCard } from './SettingsCard.tsx';
import { getMyLogins, LoginEvent } from './api/logins.ts';
import { describeUserAgent } from './describeUserAgent.ts';

/** The user's latest logins, to spot one they did not make. */
export const LoginHistoryCard = () => {
  const { t, i18n } = useTranslation();
  const { data: logins, error } = useQuery({
    queryKey: ['my-logins'],
    queryFn: getMyLogins,
  });

  const when = (date: string) =>
    new Date(date).toLocaleString(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  const device = (login: LoginEvent) => {
    const described = describeUserAgent(login.userAgent);
    if (!described) return t('userSettings.unknownDevice');
    if (described.browser && described.system) {
      return t('userSettings.browserOnSystem', described);
    }
    return described.browser ?? described.system;
  };

  return (
    <SettingsCard
      title={t('userSettings.loginsTitle')}
      description={t('userSettings.loginsDescription')}
    >
      {error ? (
        <Typography color="error">{t('userSettings.loginsFailed')}</Typography>
      ) : !logins ? (
        <Skeleton height={80} />
      ) : logins.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          {t('userSettings.noLogins')}
        </Typography>
      ) : (
        <TableContainer>
          <Table size="small" aria-label={t('userSettings.loginsTitle')}>
            <TableHead>
              <TableRow>
                <TableCell>{t('userSettings.loginDate')}</TableCell>
                <TableCell>{t('userSettings.loginDevice')}</TableCell>
                <TableCell>{t('userSettings.loginMethod')}</TableCell>
                <TableCell>{t('userSettings.loginNetwork')}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {logins.map((login) => (
                <TableRow key={login.id}>
                  <TableCell>{when(login.createdAt)}</TableCell>
                  <TableCell>
                    <Tooltip title={login.userAgent ?? ''}>
                      <span>{device(login)}</span>
                    </Tooltip>
                  </TableCell>
                  <TableCell>
                    {t(
                      login.method === 'oidc'
                        ? 'userSettings.methodOidc'
                        : 'userSettings.methodPassword',
                    )}
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>
                    {login.network ?? '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </SettingsCard>
  );
};
