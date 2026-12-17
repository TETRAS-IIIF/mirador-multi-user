import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { cleanup } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils.tsx';
import {
  dismissHighlight,
  HIGHLIGHT_MS,
  highlightControl,
} from './highlight.ts';
import { MMUDrawer } from '../../components/elements/SideDrawer/MMUDrawer.tsx';
import { TopBarSearch } from '../commandPalette/TopBarSearch.tsx';
import type { Project } from '../projects/types/types.ts';
import type { User } from '../auth/types/types.ts';

const outline = () =>
  document.querySelector('[data-testid="assistant-highlight"]');
const message = () =>
  document.querySelector('[data-testid="assistant-highlight-message"]');
const live = () => document.getElementById('mmu-assistant-highlight-live');

/** A control on screen (happy-dom gives no layout: its size is faked). */
function addTarget(target: string, visible = true) {
  const button = document.createElement('button');
  button.setAttribute('data-assistant-target', target);
  button.getBoundingClientRect = () =>
    ({
      left: 10,
      top: 20,
      right: 40,
      bottom: 60,
      width: visible ? 30 : 0,
      height: visible ? 40 : 0,
    }) as DOMRect;
  button.scrollIntoView = vi.fn();
  document.body.appendChild(button);
  return button;
}

describe('highlightControl', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });
  afterEach(() => {
    dismissHighlight();
    vi.useRealTimers();
  });

  it('outlines the control, shows the message and announces it, without taking focus', () => {
    const other = document.createElement('input');
    document.body.appendChild(other);
    other.focus();
    const button = addTarget('nav.manifests');

    expect(
      highlightControl('nav.manifests', 'Your manifests are listed here.'),
    ).toBe(true);
    expect(button.scrollIntoView).toHaveBeenCalled();
    expect(outline()).not.toBeNull();
    expect(message()?.textContent).toBe('Your manifests are listed here.');
    expect(live()?.getAttribute('aria-live')).toBe('polite');
    expect(live()?.textContent).toBe('Your manifests are listed here.');
    expect(document.activeElement).toBe(other);
  });

  it('shows a default text without a message, and cuts a long one', () => {
    addTarget('search.open');
    highlightControl('search.open');
    expect(message()?.textContent).toBe('The assistant points here');
    highlightControl('search.open', 'x'.repeat(300));
    expect(message()?.textContent).toHaveLength(160);
    // One highlight at a time.
    expect(
      document.querySelectorAll('[data-testid="assistant-highlight"]'),
    ).toHaveLength(1);
  });

  it('ignores an unknown target, or a control that is not on screen', () => {
    addTarget('nav.delete-everything');
    addTarget('project.save', false);
    expect(highlightControl('nav.delete-everything', 'Here')).toBe(false);
    expect(highlightControl('project.save', 'Here')).toBe(false);
    expect(highlightControl('assistant.jobs', 'Here')).toBe(false);
    expect(highlightControl(42)).toBe(false);
    expect(outline()).toBeNull();
    expect(message()).toBeNull();
  });

  it('picks the copy that is on screen', () => {
    addTarget('review.open', false);
    const shown = addTarget('review.open');
    expect(highlightControl('review.open', 'Open the queue')).toBe(true);
    expect(shown.scrollIntoView).toHaveBeenCalled();
  });

  it('goes away on a click, on Escape, or after a few seconds', () => {
    vi.useFakeTimers();
    addTarget('nav.groups');

    highlightControl('nav.groups', 'Groups');
    window.dispatchEvent(new Event('pointerdown'));
    expect(outline()).toBeNull();
    expect(message()).toBeNull();

    highlightControl('nav.groups', 'Groups');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(outline()).toBeNull();

    highlightControl('nav.groups', 'Groups');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    expect(outline()).not.toBeNull();
    vi.advanceTimersByTime(HIGHLIGHT_MS);
    expect(outline()).toBeNull();
    expect(message()).toBeNull();
  });
});

describe('highlight targets in the interface', () => {
  const targetsOnPage = () =>
    new Set(
      [...document.querySelectorAll('[data-assistant-target]')].map((e) =>
        e.getAttribute('data-assistant-target'),
      ),
    );

  it('the left menu carries the menu, project and shortcut targets', () => {
    renderWithProviders(
      <MMUDrawer
        handleChangeContent={() => undefined}
        setShowSignOutModal={() => undefined}
        projectSelected={{ id: 3, title: 'Codex' } as Project}
        saveProject={() => undefined}
        saveStatus="saved"
        lastSavedAt={null}
        selectedContent=""
        user={{ id: 1, _isAdmin: false } as User}
        handleGenerateSnapshot={() => undefined}
      />,
    );
    const found = targetsOnPage();
    for (const target of [
      'nav.projects',
      'nav.manifests',
      'nav.media',
      'nav.groups',
      'nav.annotations',
      'nav.settings',
      'project.save',
      'project.snapshot',
      'shortcuts.open',
    ]) {
      expect(found.has(target), target).toBe(true);
    }
  });

  it('without a project, the left menu has no project targets', () => {
    renderWithProviders(
      <MMUDrawer
        handleChangeContent={() => undefined}
        setShowSignOutModal={() => undefined}
        projectSelected={null}
        saveProject={() => undefined}
        saveStatus="saved"
        lastSavedAt={null}
        selectedContent=""
        user={{ id: 1, _isAdmin: false } as User}
        handleGenerateSnapshot={() => undefined}
      />,
    );
    const found = targetsOnPage();
    expect(found.has('project.save')).toBe(false);
    expect(found.has('project.snapshot')).toBe(false);
    expect(found.has('nav.projects')).toBe(true);
  });

  it('the search field carries the search target, collapsed or not', () => {
    renderWithProviders(
      <MemoryRouter>
        <TopBarSearch
          user={{ id: 1, _isAdmin: false } as User}
          projects={[]}
          manifests={[]}
          medias={[]}
          projectOpen={false}
          goTo={() => undefined}
        />
      </MemoryRouter>,
    );
    expect(targetsOnPage().has('search.open')).toBe(true);
    cleanup();
    renderWithProviders(
      <MemoryRouter>
        <TopBarSearch
          user={{ id: 1, _isAdmin: false } as User}
          projects={[]}
          manifests={[]}
          medias={[]}
          projectOpen={false}
          goTo={() => undefined}
          compact
        />
      </MemoryRouter>,
    );
    expect(targetsOnPage().has('search.open')).toBe(true);
  });
});
