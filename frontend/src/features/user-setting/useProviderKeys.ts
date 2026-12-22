import { useQuery } from '@tanstack/react-query';
import { getProviderKeys, isAssistantEnabled } from '../assistant/api.ts';

export const PROVIDER_KEYS_QUERY = ['provider-keys'];

/** The user's own AI keys; no request without an assistant. */
export const useProviderKeys = () =>
  useQuery({
    queryKey: PROVIDER_KEYS_QUERY,
    queryFn: getProviderKeys,
    enabled: isAssistantEnabled(),
    retry: false,
  });
