import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import {
  createMemoryRouter,
  RouterProvider,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/test-utils';
import { NavigationGuardProvider } from './NavigationGuard';
import { useUnsavedChangesGuard } from '../../utils/customHooks/useUnsavedChangesGuard';

/** An editor with one field; `blockNavigation` as given. */
const Editor = ({ blockNavigation }: { blockNavigation?: boolean }) => {
  const [text, setText] = useState('');
  useUnsavedChangesGuard(text !== '', { blockNavigation });
  return (
    <input
      aria-label="note"
      value={text}
      onChange={(event) => setText(event.target.value)}
    />
  );
};

const Page = ({ blockNavigation }: { blockNavigation?: boolean }) => {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <span data-testid="url">{location.pathname}</span>
      <button onClick={() => navigate('/app/projects')}>menu projects</button>
      <button onClick={() => navigate('/app/manifests/4')}>open 4</button>
      <button onClick={() => navigate(-1)}>browser back</button>
      <Editor blockNavigation={blockNavigation} />
    </>
  );
};

const renderAt = (entries: string[], blockNavigation?: boolean) => {
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <NavigationGuardProvider>
            <Page blockNavigation={blockNavigation} />
          </NavigationGuardProvider>
        ),
      },
    ],
    { initialEntries: entries, initialIndex: entries.length - 1 },
  );
  renderWithProviders(<RouterProvider router={router} />);
};

const url = () => screen.getByTestId('url').textContent;
const click = (name: string) =>
  act(async () => screen.getByRole('button', { name }).click());
const type = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'note' }), {
    target: { value },
  });
const dialog = () => screen.queryByText('Discard unsaved changes?');

describe('NavigationGuardProvider', () => {
  it('lets the app navigate while nothing is unsaved', async () => {
    renderAt(['/app/manifests']);
    await click('menu projects');
    expect(url()).toBe('/app/projects');
    expect(dialog()).toBeNull();
  });

  it('asks before going to another view with unsaved changes', async () => {
    renderAt(['/app/manifests']);
    type('draft');

    await click('menu projects');
    expect(dialog()).toBeTruthy();
    expect(url()).toBe('/app/manifests');

    // Keep editing: the page and its edits stay.
    await click('Keep editing');
    await waitFor(() => expect(dialog()).toBeNull());
    expect(url()).toBe('/app/manifests');
    expect(screen.getByRole('textbox', { name: 'note' })).toHaveValue('draft');

    // Discard: the navigation goes on.
    await click('menu projects');
    await click('Discard');
    expect(url()).toBe('/app/projects');
  });

  it('asks on browser back too', async () => {
    renderAt(['/app/projects', '/app/manifests']);
    type('draft');

    await click('browser back');
    expect(dialog()).toBeTruthy();
    expect(url()).toBe('/app/manifests');
    await click('Discard');
    expect(url()).toBe('/app/projects');
  });

  it('does not ask within the same view (an item of the list)', async () => {
    renderAt(['/app/manifests']);
    type('draft');
    await click('open 4');
    expect(url()).toBe('/app/manifests/4');
    expect(dialog()).toBeNull();
  });

  it('does not ask for content saved on leave', async () => {
    renderAt(['/app/manifests'], false);
    type('draft');
    await click('menu projects');
    expect(url()).toBe('/app/projects');
    expect(dialog()).toBeNull();
  });
});
