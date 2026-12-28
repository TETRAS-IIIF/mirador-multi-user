import { useNavigate } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { LoadingSpinner } from '../../../components/elements/loadingSpinner.tsx';
import { useOpenIdConnectLogin } from '../hooks/useOpenIdConnectLogin.ts';
import toast from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { BackendError, ErrorCode } from '../../../utils/error.code.ts';
import { Layout } from './Layout.tsx';
import { SubscriptionRequired } from './SubscriptionRequired.tsx';
import { OpenIdLoginError } from '../api/openIdLogin.ts';
import {
  claimOidcLoginRestart,
  clearOidcLoginRestart,
} from '../utils/oidcLoginRestart.ts';
import { startOidcLogin } from '../../../utils/utils.ts';

export const OpenIdConnect = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();

  const { mutateAsync: tryToConnectWithOpenIdConnect } =
    useOpenIdConnectLogin();
  const hasRun = useRef(false);
  // Set when login is refused for lack of an active subscription.
  const [subscriptionUrl, setSubscriptionUrl] = useState<
    string | null | undefined
  >(undefined);

  useEffect(() => {
    const tryToIdentify = async () => {
      if (hasRun.current) return;
      hasRun.current = true;

      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      const state = params.get('state');
      const iss = params.get('iss');

      if (!code) {
        navigate('/');
        return;
      }

      try {
        await tryToConnectWithOpenIdConnect({ code, state, iss });
        clearOidcLoginRestart();
        navigate('/app/projects');
      } catch (err) {
        if (
          err instanceof OpenIdLoginError &&
          err.status === 401 &&
          err.error === 'login_required' &&
          claimOidcLoginRestart()
        ) {
          startOidcLogin();
          return;
        }
        const code = (err as BackendError)?.code;
        if (code === ErrorCode.SUBSCRIPTION_REQUIRED) {
          setSubscriptionUrl((err as BackendError).subscriptionUrl ?? null);
          return;
        }
        toast.error(
          t(
            code === ErrorCode.SUBSCRIPTION_CHECK_UNAVAILABLE
              ? 'subscriptionCheckUnavailable'
              : code === ErrorCode.ACCOUNT_SUSPENDED
                ? 'accountSuspended'
                : 'error_openIdConnect_failure',
          ),
        );
        console.error('❌ OIDC login failed:', err);
        navigate('/');
      }
    };

    tryToIdentify();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once: the login/impersonation token is single-use
  }, []);

  if (subscriptionUrl !== undefined) {
    return (
      <Layout title={t('subscriptionRequiredTitle')}>
        <SubscriptionRequired
          subscriptionUrl={subscriptionUrl}
          onBack={() => navigate('/')}
        />
      </Layout>
    );
  }

  return <LoadingSpinner />;
};
