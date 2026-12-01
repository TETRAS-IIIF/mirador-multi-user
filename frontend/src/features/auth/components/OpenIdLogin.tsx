import { Button, Grid } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { startOidcLogin } from '../../../utils/utils.ts';

export const OpenIdLogin = () => {
  const { t } = useTranslation();

  return (
    <Grid>
      <Button
        fullWidth
        variant="contained"
        color="primary"
        onClick={startOidcLogin}
      >
        {t('openid_connection')}
      </Button>
    </Grid>
  );
};
