import { describe, expect, it } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import JsonEditorWithControls from './jsonAvancedEditor';

// Uses the real json-edit-react: the other test file mocks it, so it cannot
// see how many nodes the library draws.

/** A Mirador workspace of about 250 KB, like a large project's. */
const largeWorkspace = () => {
  const windows: Record<string, unknown> = {};
  for (let w = 0; w < 30; w++) {
    windows[`window-${w}`] = {
      id: `window-${w}`,
      manifestId: `https://example.org/manifest-${w}.json`,
      canvasIds: Array.from({ length: 100 }, (_, i) => `canvas-${i}`),
      annotations: Array.from({ length: 100 }, (_, i) => ({
        id: `annotation-${i}`,
        body: { type: 'TextualBody', value: `Comment ${i}` },
        target: `canvas-${i}`,
      })),
    };
  }
  return { config: { language: 'en' }, windows };
};

describe('the JSON editor with a large project workspace', () => {
  it('opens with only the top level drawn', async () => {
    let container!: HTMLElement;
    await act(async () => {
      ({ container } = renderWithProviders(
        <JsonEditorWithControls initialData={largeWorkspace()} />,
      ));
    });

    const editor = screen.getByTestId('json-editor-area');
    expect(editor.textContent).toContain('windows');
    expect(editor.textContent).not.toContain('window-0');
    // Every node drawn before the fix: over 500,000 elements, and the tab froze.
    expect(container.querySelectorAll('*').length).toBeLessThan(1000);
  }, 30000);

  it('still folds and unfolds the tree from the toolbar', async () => {
    await act(async () => {
      renderWithProviders(
        <JsonEditorWithControls
          initialData={{ windows: { 'window-0': { id: 'window-0' } } }}
        />,
      );
    });
    const editor = screen.getByTestId('json-editor-area');
    // A folded node's arrow is turned by 90 degrees.
    const folded = () =>
      editor.querySelectorAll('.jer-collapse-icon.jer-rotate-90').length;
    const arrows = () => editor.querySelectorAll('.jer-collapse-icon').length;

    // Root open, `windows` folded.
    expect(arrows()).toBe(2);
    expect(folded()).toBe(1);

    await act(async () => {
      fireEvent.click(screen.getByTitle('Expand all'));
    });
    expect(arrows()).toBe(3);
    expect(folded()).toBe(0);

    await act(async () => {
      fireEvent.click(screen.getByTitle('Collapse all'));
    });
    expect(folded()).toBe(3);
  });
});
