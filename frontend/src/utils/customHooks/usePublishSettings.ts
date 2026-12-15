import { Settings } from '../../features/admin/types/type.ts';
import { getSettingValue, SettingKeys } from '../utils.ts';
import { useAdminSettings } from './useAdminSettings.ts';

/**
 * Publishing projects as snapshots is on unless the instance says otherwise.
 * A missing value (settings not loaded yet, or an older backend) keeps today's
 * behaviour: publishing on.
 */
export const isPublishAllowed = (settings: Settings | undefined) => {
  const value = getSettingValue(SettingKeys.ALLOW_PUBLISH, settings);
  return value === undefined || value === 'true';
};

/** Explore needs publishing: off whenever publishing is off. */
export const isExploreEnabled = (settings: Settings | undefined) =>
  isPublishAllowed(settings) &&
  getSettingValue(SettingKeys.EXPLORE_ENABLED, settings) === 'true';

/** The instance's publishing switches, from the public `GET /settings`. */
export const usePublishSettings = () => {
  const { data, isLoading } = useAdminSettings();
  return {
    publishAllowed: isPublishAllowed(data),
    exploreEnabled: isExploreEnabled(data),
    isLoading,
  };
};
