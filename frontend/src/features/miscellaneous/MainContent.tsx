import { useLogout, useUser } from '../../utils/auth.tsx';
import { Alert, Box, Grid } from '@mui/material';
import { SideDrawer } from '../../components/elements/SideDrawer.tsx';
import { useState } from 'react';
import { NotConfirmedAccount } from '../auth/components/NotConfirmedAccount.tsx';
import { ErrorCode } from '../../utils/error.code.ts';
import { ValidateTerms } from '../auth/components/validateTerms.tsx';
import { LoadingSpinner } from '../../components/elements/loadingSpinner.tsx';
import { SubscriptionRequired } from '../auth/components/SubscriptionRequired.tsx';
import { Layout } from '../auth/components/Layout.tsx';
import { useTranslation } from 'react-i18next';

export const MainContent = () => {
  const user = useUser();
  const logout = useLogout({});
  const { t } = useTranslation();
  const [selectedProjectId, setSelectedProjectId] = useState<
    number | undefined
  >(undefined);
  const [viewer, setViewer] = useState<any>(undefined);

  const handleSetProjectId = (id: number | undefined) => {
    setSelectedProjectId(id);
  };

  if (user.isError) {
    const error = user.error as {
      code?: string;
      subscriptionUrl?: string | null;
    };
    if (error.code === ErrorCode.EMAIL_NOT_CONFIRMED) {
      return <NotConfirmedAccount />;
    }
    if (error.code === ErrorCode.SUBSCRIPTION_REQUIRED) {
      return (
        <Layout title={t('subscriptionRequiredTitle')}>
          <SubscriptionRequired
            subscriptionUrl={error.subscriptionUrl}
            onBack={() => logout.mutate({})}
          />
        </Layout>
      );
    }
    if (error.code === ErrorCode.SUBSCRIPTION_CHECK_UNAVAILABLE) {
      return (
        <Layout title={t('subscriptionRequiredTitle')}>
          <Alert severity="warning">{t('subscriptionCheckUnavailable')}</Alert>
        </Layout>
      );
    }
  }
  if (!user?.data) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '100vh',
        }}
      >
        <LoadingSpinner />
      </Box>
    );
  }
  if (!user.data.termsValidatedAt) {
    return <ValidateTerms />;
  }

  if (!user.data.id) {
    return <NotConfirmedAccount />;
  }

  const handleDisconnect = () => {
    logout.mutate({});
  };
  return (
    <Grid container direction="row" sx={{ padding: 0 }}>
      <SideDrawer
        user={user.data}
        handleDisconnect={handleDisconnect}
        viewer={viewer}
        setViewer={setViewer}
        selectedProjectId={selectedProjectId}
        setSelectedProjectId={handleSetProjectId}
      />
    </Grid>
  );
};
