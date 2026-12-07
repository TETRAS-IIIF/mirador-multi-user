import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { handleImpersonationCallback } from '../api/initiateImpersonation.ts';
import { toastError } from '../../../utils/toastError.tsx';

export const Impersonate = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const hasRun = useRef(false);

  useEffect(() => {
    if (hasRun.current) return;
    hasRun.current = true;

    const impersonate = async () => {
      const params = new URLSearchParams(window.location.search);
      const token = params.get('token');
      const userId = params.get('userId');

      if (token && userId) {
        try {
          await handleImpersonationCallback(token, Number(userId));
        } catch (error) {
          console.error('Failed to impersonate user:', error);
          // The token is single-use: no Retry, start again from the admin panel.
          toastError(t, { what: t('impersonateLinkFailed'), error });
          navigate('/');
        }
      } else {
        navigate('/');
      }
    };

    impersonate();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once: the login/impersonation token is single-use
  }, []);

  return <div>{t('loadingImpersonate')}</div>;
};
