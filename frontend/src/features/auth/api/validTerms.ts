import storage from '../../../utils/storage.ts';
import { useMutation } from '@tanstack/react-query';
import { throwIfNotOk } from '../../../utils/errorMessage.ts';

/** Records that the user accepted the terms; throws when it failed. */
const validTerms = async () => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/users/validTerms`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  );
  throwIfNotOk(response, 'Terms validation');
  return response.status;
};

export const useValidTerms = (opts?: {
  onSuccess?: () => void;
  onError?: (e: unknown) => void;
}) => {
  return useMutation({
    mutationFn: validTerms,
    ...opts,
  });
};
