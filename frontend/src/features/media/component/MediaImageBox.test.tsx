import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { MediaImageBox } from './MediaImageBox';
import { Media } from '../types/types';
import { MEDIA_TYPES } from '../../../utils/mmu_types';

const renderBox = (mediaTypes: MEDIA_TYPES) =>
  renderWithProviders(
    <MediaImageBox
      media={
        { id: 1, title: 'A file', hash: '', mediaTypes } as unknown as Media
      }
      handleCopyToClipBoard={() => undefined}
    />,
  );

describe('media tray badge', () => {
  it.each([
    [MEDIA_TYPES.IMAGE, 'ImageIcon'],
    [MEDIA_TYPES.VIDEO, 'OndemandVideoIcon'],
    [MEDIA_TYPES.OTHER, 'DescriptionIcon'],
  ])('shows the %s badge', (type, icon) => {
    renderBox(type);
    expect(screen.getByTestId(icon)).toBeTruthy();
    const others = ['ImageIcon', 'OndemandVideoIcon', 'DescriptionIcon'].filter(
      (i) => i !== icon,
    );
    others.forEach((i) => expect(screen.queryByTestId(i)).toBeNull());
  });
});
