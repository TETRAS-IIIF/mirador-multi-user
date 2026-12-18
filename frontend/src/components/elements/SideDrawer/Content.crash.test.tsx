import { screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ComponentProps } from 'react';
import { renderWithProviders } from '../../../test/test-utils';
import { MENU_ELEMENT } from '../../../utils/utils.ts';
import { Content } from './Content';

vi.mock('./ProjectWorkspace', () => ({
  ProjectWorkspace: () => {
    throw new Error('viewer crashed');
  },
}));
vi.mock('../../../features/auth/components/confirmDisconect', () => ({
  ConfirmDisconnect: () => <p>sign out?</p>,
}));

afterEach(() => vi.restoreAllMocks());

it('a crash of the open project leaves the rest of the app working', () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const props = {
    user: { id: 1 },
    selectedProjectId: 3,
    projectSelected: { id: 3 },
    selectedContent: MENU_ELEMENT.PROJECTS,
    showSignOutModal: true,
    setShowSignOutModal: vi.fn(),
  } as unknown as ComponentProps<typeof Content>;

  renderWithProviders(<Content {...props} />);

  expect(screen.getByText(/viewer crashed/)).toBeInTheDocument();
  expect(screen.getByText('sign out?')).toBeInTheDocument();
});
