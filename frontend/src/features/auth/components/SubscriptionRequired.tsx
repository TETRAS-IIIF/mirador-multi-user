import { Alert, Box, Button, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';

/** Only http(s) links from the backend are rendered. */
const safeUrl = (url?: string | null) => {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.href
      : undefined;
  } catch {
    return undefined;
  }
};

type SubscriptionRequiredProps = {
  subscriptionUrl?: string | null;
  onBack?: () => void;
};

/** Shown when login is refused because the subscription is not active. */
export const SubscriptionRequired = ({
  subscriptionUrl,
  onBack,
}: SubscriptionRequiredProps) => {
  const { t } = useTranslation();
  const href = safeUrl(subscriptionUrl);

  return (
    <Box sx={{ width: '100%', maxWidth: 560, mx: 'auto' }}>
      <Alert severity="warning" sx={{ mb: 2 }}>
        <strong>{t('subscriptionRequiredTitle')}</strong>
        <br />
        {t('subscriptionRequiredMessage')}
      </Alert>
      <Stack direction="row" spacing={2} sx={{ justifyContent: 'center' }}>
        {href && (
          <Button variant="contained" href={href}>
            {t('subscriptionRequiredLink')}
          </Button>
        )}
        {onBack && (
          <Button variant="text" onClick={onBack}>
            {t('backToLogin')}
          </Button>
        )}
      </Stack>
    </Box>
  );
};
