import storage from '../../../utils/storage.ts';
import { User } from '../types/types.ts';
import { ErrorCode } from '../../../utils/error.code.ts';

export const getUser = async (): Promise<User> => {
  const token = storage.getToken();
  try {
    const response = await fetch(
      `${import.meta.env.VITE_BACKEND_URL}/auth/profile`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
    );
    const data = await response.json();

    if (!response.ok) {
      const error = new Error(data.message || 'Failed to fetch user') as any;

      if (data?.code) {
        error.code = data.code;
        if (data.subscriptionUrl) error.subscriptionUrl = data.subscriptionUrl;
      } else {
        error.code = response.status;
      }

      throw error;
    }

    return data;
  } catch (error: any) {
    // Shown by MainContent; the token stays so the user is let in again
    // once the subscription is active.
    const keepToken = [
      ErrorCode.EMAIL_NOT_CONFIRMED,
      ErrorCode.SUBSCRIPTION_REQUIRED,
      ErrorCode.SUBSCRIPTION_CHECK_UNAVAILABLE,
    ].includes(error.code);
    if (keepToken) {
      const rejectionError =
        error instanceof Error
          ? error
          : new Error(error.message || 'Unknown error');
      (rejectionError as any).code = error.code;
      return Promise.reject(rejectionError);
    }

    storage.clearToken();
    window.location.reload();

    throw error instanceof Error ? error : new Error(String(error));
  }
};
