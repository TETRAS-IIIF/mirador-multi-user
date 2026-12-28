import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { UnMutableSettingsViewer } from './UnMutableSettingsViewer';

const rowOf = (label: string) =>
  screen.getByText(label).closest('tr')?.textContent ?? '';

const show = (...settings: [string, string][]) =>
  renderWithProviders(<UnMutableSettingsViewer settings={settings} />);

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

describe('UnMutableSettingsViewer: tables and values', () => {
  it('separates the state of the instance from the .env settings', () => {
    show(
      ['ADMIN_MAIL', 'admin@example.org'],
      ['PASSWORD_MIN_LENGTH', '12'],
      ['DB_SIZE', '3.59'],
      ['LAST_STARTING_TIME', 'Monday'],
    );
    const labels = (table: string) =>
      within(screen.getByRole('table', { name: table }))
        .getAllByRole('row')
        .slice(1) // the header
        .map((row) => row.querySelector('td')?.textContent);

    expect(labels('Instance Information')).toEqual([
      'Database Size',
      'Last Starting Time',
    ]);
    expect(labels('Configuration File Settings')).toEqual([
      'Admin Email',
      'Minimum Password Length',
    ]);
    expect(rowOf('Admin Email')).toContain('admin@example.org');
    screen.getByText(/can only be changed there/);
  });

  it('writes the unit of a size once', () => {
    show(['DB_SIZE', '3.59']);
    expect(rowOf('Database Size')).toBe('Database Size3.59 MB');
  });

  it.each([
    ['0', 'ERROR'],
    ['2', 'DEBUG'],
    ['4', 'VERBOSE'],
    // Not a level the backend knows: shown as it is.
    ['9', '9'],
  ])('writes the log level %s as %s', (level, name) => {
    show(['BACKEND_LOG_LVL', level]);
    expect(rowOf('Backend Log Level')).toBe(`Backend Log Level${name}`);
  });

  it('links web addresses only', () => {
    show(
      ['SWAGGER_URL', 'http://localhost:3000/api'],
      ['IIIF_IMAGE_SERVER', 'https://iiif.example.org'],
      ['INSTANCE_NAME', 'demo'],
      ['API_URL', 'javascript:alert(1)'],
    );
    expect(
      screen.getAllByRole('link').map((link) => link.getAttribute('href')),
    ).toEqual(['http://localhost:3000/api', 'https://iiif.example.org']);
  });
});
