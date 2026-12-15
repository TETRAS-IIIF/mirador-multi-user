import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useRoutes } from 'react-router-dom';
import {
  ADMIN_TABS,
  adminPath,
  adminUserPath,
  parseAppPath,
  pathOfMenu,
  SETTINGS_TABS,
  settingsTabPath,
} from '../appPaths';
import { protectedRoutes } from '../protectedRoutes';
import { MENU_ELEMENT } from '../../utils/utils';

vi.mock('../../features/miscellaneous/MainContent.tsx', () => ({
  MainContent: () => <p>main content</p>,
}));

describe('appPaths', () => {
  it('gives every menu section a URL that leads back to it', () => {
    for (const content of Object.values(MENU_ELEMENT)) {
      expect(parseAppPath(pathOfMenu(content))).toEqual({ content });
    }
  });

  it('reads the project and the manifest ids', () => {
    expect(parseAppPath('/app/projects/12')).toEqual({
      content: MENU_ELEMENT.PROJECTS,
      projectId: 12,
    });
    expect(parseAppPath('/app/manifests/3/')).toEqual({
      content: MENU_ELEMENT.MANIFEST,
      manifestId: 3,
    });
  });

  it('reads the settings tab', () => {
    expect(parseAppPath('/app/settings/security')).toEqual({
      content: MENU_ELEMENT.SETTING,
      settingsTab: 'security',
    });
    for (const tab of SETTINGS_TABS) {
      expect(parseAppPath(settingsTabPath(tab))?.settingsTab).toBe(tab);
    }
  });

  it('reads the admin tab', () => {
    for (const tab of ADMIN_TABS) {
      expect(parseAppPath(adminPath(tab))).toEqual({
        content: MENU_ELEMENT.ADMIN,
        adminTab: tab,
      });
    }
  });

  it('reads the user of the admin detail page', () => {
    expect(parseAppPath(adminUserPath(42))).toEqual({
      content: MENU_ELEMENT.ADMIN,
      adminTab: 'users',
      adminUserId: 42,
    });
  });

  it.each([
    '/app/settings/unknown',
    '/app/settings/1',
    '/app/admin/users/0',
    '/app/admin/users/abc',
    '/app/admin/settings/3',
    '/app/admin/users/3/extra',
    '/app/projects/1/2',
    '/app/admin/unknown',
    '/app/admin/3',
    '/app/admin/users/extra',
    '/app/projects/users',
    '/app',
    '/app/unknown',
    '/app/projects/abc',
    '/app/projects/0',
    '/app/media/4',
    '/app/projects/1/extra',
    '/elsewhere/projects',
  ])('shows no view at %s', (path) => {
    expect(parseAppPath(path)).toBeNull();
  });
});

const Routes = () => (
  <>
    <span data-testid="url">{useLocation().pathname}</span>
    {useRoutes(protectedRoutes)}
  </>
);

describe('protected routes', () => {
  it.each(['/app/my-projects', '/app/my-projects/anything', '/nowhere'])(
    'redirects %s to the projects list',
    (path) => {
      render(
        <MemoryRouter initialEntries={[path]}>
          <Routes />
        </MemoryRouter>,
      );
      expect(screen.getByTestId('url')).toHaveTextContent(/^\/app\/projects$/);
      expect(screen.getByText('main content')).toBeInTheDocument();
    },
  );

  it('shows the app on every view URL', () => {
    render(
      <MemoryRouter initialEntries={['/app/manifests/5']}>
        <Routes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('url')).toHaveTextContent('/app/manifests/5');
    expect(screen.getByText('main content')).toBeInTheDocument();
  });
});
