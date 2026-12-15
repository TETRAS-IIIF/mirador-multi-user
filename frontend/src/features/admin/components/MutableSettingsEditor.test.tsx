import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { MutableSettingsEditor } from './MutableSettingsEditor';

const switchOf = (label: string) =>
  screen.getByLabelText(label) as HTMLInputElement;

const render = (publish: string, explore: string) =>
  renderWithProviders(
    <MutableSettingsEditor
      settings={[
        { id: 1, key: 'ALLOW_PUBLISH', value: publish },
        { id: 2, key: 'EXPLORE_ENABLED', value: explore },
      ]}
    />,
  );

describe('MutableSettingsEditor: publishing switches', () => {
  it('shows both switches with their labels', () => {
    render('true', 'false');
    expect(switchOf('Allow publishing').checked).toBe(true);
    expect(switchOf('Allow publishing').disabled).toBe(false);
    expect(switchOf('Enable Explore').checked).toBe(false);
    expect(switchOf('Enable Explore').disabled).toBe(false);
  });

  it('greys out Explore while publishing is off', () => {
    render('false', 'true');
    expect(switchOf('Allow publishing').disabled).toBe(false);
    expect(switchOf('Enable Explore').disabled).toBe(true);
  });
});
