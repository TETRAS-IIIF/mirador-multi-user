import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import dayjs from 'dayjs';
import { renderWithProviders } from '../../../test/test-utils';
import { ContentSidePanelManifest } from './ContentSidePanelManifest';
import { Manifest } from '../types/types';
import { UserGroup } from '../../user-group/types/types';
import { User } from '../../auth/types/types';
import { OBJECT_ORIGIN } from '../../../utils/mmu_types';

const manifest = (id: number, title: string): Manifest =>
  ({
    id,
    title,
    hash: '',
    path: `https://example.org/${id}/manifest.json`,
    origin: OBJECT_ORIGIN.LINK,
    thumbnailUrl: 'https://example.org/thumb.jpg',
    created_at: dayjs('2026-01-01'),
    updated_at: dayjs('2026-01-01').add(id, 'day'),
  }) as unknown as Manifest;

// 10 manifests, newest first: the 2 "Alpha" ones are on page 1.
const manifests = [
  ...Array.from({ length: 8 }, (_, i) => manifest(i + 1, `Beta ${i + 1}`)),
  manifest(9, 'Alpha one'),
  manifest(10, 'Alpha two'),
];

const renderPanel = () =>
  renderWithProviders(
    <ContentSidePanelManifest
      manifests={manifests}
      userPersonalGroup={{ id: 1 } as UserGroup}
      user={{ id: 1 } as User}
      fetchManifestForUser={() => undefined}
    />,
  );

describe('manifests side panel pagination', () => {
  const initialHeight = window.innerHeight;

  beforeEach(() => {
    // 2 rows of 2 columns: 4 manifests per page, so 3 pages without a filter.
    window.innerHeight = 570;
  });

  afterEach(() => {
    window.innerHeight = initialHeight;
  });

  it('counts pages over the filtered list and goes back to the first page', () => {
    renderPanel();
    expect(screen.getByRole('button', { name: 'Go to page 3' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Go to page 3' }));
    expect(screen.queryByText('Alpha one')).toBeNull();

    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Alpha' },
    });

    expect(screen.queryByRole('button', { name: 'Go to page 2' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Go to page 3' })).toBeNull();
    expect(screen.getByText('Alpha one')).toBeTruthy();
    expect(screen.getByText('Alpha two')).toBeTruthy();
  });
});
