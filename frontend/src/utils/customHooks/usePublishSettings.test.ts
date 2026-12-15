import { describe, expect, it } from 'vitest';
import { isExploreEnabled, isPublishAllowed } from './usePublishSettings';
import { Settings } from '../../features/admin/types/type';

const settings = (values: Record<string, string>): Settings => ({
  mutableSettings: Object.entries(values).map(([key, value], id) => ({
    id,
    key,
    value,
  })),
  unMutableSettings: [],
});

describe('publishing switches', () => {
  it('keeps publishing on while settings are unknown', () => {
    expect(isPublishAllowed(undefined)).toBe(true);
    expect(isPublishAllowed(settings({}))).toBe(true);
    expect(isExploreEnabled(undefined)).toBe(false);
  });

  it('follows ALLOW_PUBLISH', () => {
    expect(isPublishAllowed(settings({ ALLOW_PUBLISH: 'true' }))).toBe(true);
    expect(isPublishAllowed(settings({ ALLOW_PUBLISH: 'false' }))).toBe(false);
  });

  it('turns Explore off when publishing is off', () => {
    expect(
      isExploreEnabled(
        settings({ ALLOW_PUBLISH: 'true', EXPLORE_ENABLED: 'true' }),
      ),
    ).toBe(true);
    expect(
      isExploreEnabled(
        settings({ ALLOW_PUBLISH: 'false', EXPLORE_ENABLED: 'true' }),
      ),
    ).toBe(false);
    expect(
      isExploreEnabled(
        settings({ ALLOW_PUBLISH: 'true', EXPLORE_ENABLED: 'false' }),
      ),
    ).toBe(false);
  });
});
