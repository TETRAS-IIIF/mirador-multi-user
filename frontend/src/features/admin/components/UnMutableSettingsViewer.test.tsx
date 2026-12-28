import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { UnMutableSettingsViewer } from './UnMutableSettingsViewer';

const rowOf = (label: string) =>
  screen.getByText(label).closest('tr')?.textContent ?? '';

describe('UnMutableSettingsViewer: image server', () => {
  it('says when images are served by Caddy only', () => {
    renderWithProviders(
      <UnMutableSettingsViewer
        settings={[
          ['CADDY_URL', 'http://localhost:9000'],
          ['IIIF_IMAGE_SERVER', ''],
          ['IIIF_IMAGE_AUTH', 'off'],
        ]}
      />,
    );
    expect(rowOf('Caddy URL (file server)')).toContain('http://localhost:9000');
    expect(rowOf('IIIF image server (Cantaloupe)')).toContain(
      'None: images are served by Caddy',
    );
    expect(rowOf('Image server access control')).toContain('Off');
  });

  it('shows the Cantaloupe URL and its access control', () => {
    renderWithProviders(
      <UnMutableSettingsViewer
        settings={[
          ['IIIF_IMAGE_SERVER', 'https://iiif.example.org'],
          ['IIIF_IMAGE_AUTH', 'on'],
        ]}
      />,
    );
    expect(rowOf('IIIF image server (Cantaloupe)')).toContain(
      'https://iiif.example.org',
    );
    expect(rowOf('Image server access control')).toContain(
      'On: image tokens are checked',
    );
  });
});

describe('UnMutableSettingsViewer: migrations', () => {
  const chipOf = (label: string) =>
    screen.getByText(label).closest('.MuiChip-root');

  it('is green when no migration is pending', () => {
    renderWithProviders(
      <UnMutableSettingsViewer
        settings={[
          ['LAST_MIGRATION_NAME', 'UserSuspendedAt1798000000000'],
          ['PENDING_MIGRATIONS', ''],
        ]}
      />,
    );
    expect(rowOf('Last Migration Run')).toContain(
      'UserSuspendedAt1798000000000',
    );
    expect(chipOf('None')).toHaveClass('MuiChip-colorSuccess');
  });

  it('is red and names every pending migration', () => {
    renderWithProviders(
      <UnMutableSettingsViewer
        settings={[
          [
            'PENDING_MIGRATIONS',
            'RealtimeEventLog1797900000000, UserSuspendedAt1798000000000',
          ],
        ]}
      />,
    );
    expect(chipOf('2 pending')).toHaveClass('MuiChip-colorError');
    screen.getByText('RealtimeEventLog1797900000000');
    screen.getByText('UserSuspendedAt1798000000000');
  });
});
