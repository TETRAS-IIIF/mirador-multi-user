import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/test-utils.tsx';
import { ShortcutHelp } from './ShortcutHelp.tsx';
import { ShortcutHint } from './ShortcutHint.tsx';
import { TopBarSearch } from './TopBarSearch.tsx';
import { dismissedHints } from './shortcutHints.ts';
import { SHORTCUT_CONTEXTS, shortcutsOf } from './shortcuts.ts';
import type { User } from '../auth/types/types.ts';

vi.mock('../mirador/api/annotationApi.ts', () => ({
  searchAnnotations: vi.fn(),
}));
vi.mock('../assistant/api.ts', () => ({
  isAssistantEnabled: vi.fn(() => false),
}));

const pressQuestionMark = (target: Element = document.body) =>
  fireEvent.keyDown(target, { key: '?', shiftKey: true });

const sheet = () =>
  screen.queryByRole('dialog', { name: 'Keyboard shortcuts' });

describe('Keyboard shortcut sheet', () => {
  it('opens with ? from anywhere and lists the shortcuts by context', async () => {
    renderWithProviders(<ShortcutHelp />);
    expect(sheet()).not.toBeInTheDocument();

    pressQuestionMark();
    const dialog = await screen.findByRole('dialog', {
      name: 'Keyboard shortcuts',
    });
    for (const name of [
      'Everywhere',
      /^Reviewing drafts/,
      /^Annotation editor/,
      /^JSON editor/,
    ]) {
      expect(within(dialog).getByRole('heading', { name })).toBeInTheDocument();
    }
    const review = within(dialog).getByRole('region', {
      name: /^Reviewing drafts/,
    });
    expect(within(review).getByText('Accept the draft')).toBeInTheDocument();
    expect(within(review).getByLabelText('A')).toBeInTheDocument();
    const editor = within(dialog).getByRole('region', {
      name: /^Annotation editor/,
    });
    expect(within(editor).getByText('Freehand')).toBeInTheDocument();
    expect(within(editor).getByLabelText('Ctrl Shift Z')).toBeInTheDocument();

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Close' }),
    );
    await waitFor(() => expect(sheet()).not.toBeInTheDocument());
  });

  it('leaves ? alone while typing', () => {
    renderWithProviders(
      <>
        <input aria-label="other field" />
        <ShortcutHelp />
      </>,
    );
    pressQuestionMark(screen.getByLabelText('other field'));
    expect(sheet()).not.toBeInTheDocument();
  });

  it('opens from the search box action', async () => {
    renderWithProviders(
      <>
        <TopBarSearch
          user={{ id: 7, _isAdmin: false } as User}
          projects={[]}
          manifests={[]}
          medias={[]}
          projectOpen={false}
          goTo={vi.fn()}
        />
        <ShortcutHelp />
      </>,
    );
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    await userEvent.click(
      await screen.findByRole('option', { name: /Keyboard shortcuts/ }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'Keyboard shortcuts' }),
    ).toBeInTheDocument();
  });

  it('has a label for every shortcut, in English and French', async () => {
    const en = (await import('../translation/en/translation.json')).default;
    const fr = (await import('../translation/fr/translation.json')).default;
    const lookup = (tree: unknown, key: string) =>
      key
        .split('.')
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown>)?.[part],
          tree,
        );
    for (const context of SHORTCUT_CONTEXTS) {
      expect(lookup(en, `shortcutHelp.contexts.${context}`)).toBeTruthy();
      expect(lookup(fr, `shortcutHelp.contexts.${context}`)).toBeTruthy();
      for (const shortcut of shortcutsOf(context)) {
        expect(lookup(en, shortcut.labelKey), shortcut.labelKey).toBeTruthy();
        expect(lookup(fr, shortcut.labelKey), shortcut.labelKey).toBeTruthy();
      }
    }
  });
});

describe('Review key hint', () => {
  it('names every key of the shortcut sheet, in English and French', async () => {
    const en = (await import('../translation/en/translation.json')).default;
    const fr = (await import('../translation/fr/translation.json')).default;
    const hints = {
      en: en.shortcutHelp.reviewHint,
      fr: fr.shortcutHelp.reviewHint,
    };
    const spelled: Record<string, Record<string, string>> = {
      en: { Esc: 'Esc' },
      fr: { Esc: 'Échap' },
    };
    for (const [lang, hint] of Object.entries(hints)) {
      for (const shortcut of shortcutsOf('review')) {
        for (const key of shortcut.keys) {
          const word = spelled[lang][key] ?? key;
          expect(hint, `${lang}: ${shortcut.id}`).toMatch(
            new RegExp(`(^|[\\s:,/])${word}([\\s,.]|$)`),
          );
        }
      }
    }
  });
});

/** The Annotations page's tabs, as the review queue draws them. */
/** The Annotations page's tip; the button goes to `?tab=review`. */
function AnnotationsPageHint() {
  const [reviewQueue, setReviewQueue] = useState(false);
  return (
    <>
      <button onClick={() => setReviewQueue(true)}>To review</button>
      <ShortcutHint
        userId={7}
        workspaceOpen={false}
        annotationsPage
        reviewQueue={reviewQueue}
      />
    </>
  );
}

describe('First-time shortcut tips', () => {
  // In-memory storage: Node 25+ has its own global localStorage, which is
  // undefined without --localstorage-file and hides happy-dom's.
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, String(value)),
      removeItem: (key: string) => items.delete(key),
      clear: () => items.clear(),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows the workspace tip once, until dismissed, per user', async () => {
    const { unmount } = renderWithProviders(
      <ShortcutHint userId={7} workspaceOpen annotationsPage={false} />,
    );
    const tip = screen.getByTestId('shortcut-hint-workspace');
    expect(tip).toHaveTextContent('Press ? to see all keyboard shortcuts');

    await userEvent.click(within(tip).getByRole('button', { name: 'Got it' }));
    expect(
      screen.queryByTestId('shortcut-hint-workspace'),
    ).not.toBeInTheDocument();
    expect(dismissedHints(7)).toEqual(['workspace']);
    unmount();

    // Next visit: no tip for this user...
    const again = renderWithProviders(
      <ShortcutHint userId={7} workspaceOpen annotationsPage={false} />,
    );
    expect(
      screen.queryByTestId('shortcut-hint-workspace'),
    ).not.toBeInTheDocument();
    again.unmount();
    // ...but another user of this browser still gets it.
    renderWithProviders(
      <ShortcutHint userId={8} workspaceOpen annotationsPage={false} />,
    );
    expect(screen.getByTestId('shortcut-hint-workspace')).toBeInTheDocument();
  });

  it('shows the review queue tip when its tab is opened', async () => {
    renderWithProviders(<AnnotationsPageHint />);
    expect(screen.getByTestId('shortcut-hint-annotations')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'To review' }));
    const tip = await screen.findByTestId('shortcut-hint-review');
    expect(tip).toHaveTextContent('press J / K to move, A to accept');
    await userEvent.click(within(tip).getByRole('button', { name: 'Got it' }));
    // The page's own tip comes back until it is dismissed too.
    expect(
      await screen.findByTestId('shortcut-hint-annotations'),
    ).toBeInTheDocument();
    expect(dismissedHints(7)).toEqual(['review']);
  });

  it('opens the sheet from the tip', async () => {
    renderWithProviders(
      <>
        <ShortcutHint userId={7} workspaceOpen annotationsPage={false} />
        <ShortcutHelp />
      </>,
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Show shortcuts' }),
    );
    expect(
      await screen.findByRole('dialog', { name: 'Keyboard shortcuts' }),
    ).toBeInTheDocument();
  });

  it('stays hidden in automated browsers', () => {
    Object.defineProperty(navigator, 'webdriver', {
      value: true,
      configurable: true,
    });
    renderWithProviders(
      <ShortcutHint userId={7} workspaceOpen annotationsPage={false} />,
    );
    expect(
      screen.queryByTestId('shortcut-hint-workspace'),
    ).not.toBeInTheDocument();
    delete (navigator as { webdriver?: boolean }).webdriver;
  });
});
