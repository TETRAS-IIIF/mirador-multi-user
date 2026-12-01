import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isPageAction,
  registerAnnotationFilters,
  registerNavigator,
  runPageAction,
} from './uiBridge.ts';
import type { AssistantPage } from './api.ts';

/** A fake app shell: pages change when asked; controls appear on their page. */
function shell(start: AssistantPage | 'project' = 'projects') {
  let current: AssistantPage | 'project' = start;
  const goToPage = vi.fn((page: AssistantPage) => {
    current = page;
  });
  const unregister = registerNavigator({
    goToPage,
    currentPage: () => current,
  });
  return { goToPage, unregister };
}

function addControl(value: string) {
  const button = document.createElement('button');
  button.setAttribute('data-assistant-control', value);
  // happy-dom: a visible element has client rects.
  button.getClientRects = () =>
    [{ left: 10, top: 20, width: 30, height: 40 }] as unknown as DOMRectList;
  button.scrollIntoView = vi.fn();
  document.body.appendChild(button);
  return button;
}

describe('uiBridge', () => {
  let cleanup: (() => void)[] = [];
  beforeEach(() => {
    cleanup = [];
    document.body.innerHTML = '';
  });
  afterEach(() => cleanup.forEach((f) => f()));

  it('knows the page actions, not the viewer ones', () => {
    expect(isPageAction('navigate')).toBe(true);
    expect(isPageAction('set_page_filters')).toBe(true);
    expect(isPageAction('show_control')).toBe(true);
    expect(isPageAction('open_canvas')).toBe(false);
  });

  it('answers that page actions are not available without the app shell', async () => {
    expect(await runPageAction('navigate', { page: 'media' })).toMatch(
      /not available/,
    );
  });

  it('navigate shows the page, like a click in the menu', async () => {
    const { goToPage, unregister } = shell('projects');
    cleanup.push(unregister);
    expect(await runPageAction('navigate', { page: 'media' })).toBe(
      'Opened the media page.',
    );
    expect(goToPage).toHaveBeenCalledWith('media');
    // Already there: nothing to do.
    await runPageAction('navigate', { page: 'media' });
    expect(goToPage).toHaveBeenCalledTimes(1);
  });

  it('navigate to a project points at its Open button, without opening it', async () => {
    const { goToPage, unregister } = shell('media');
    cleanup.push(unregister);
    const button = addControl('open-project:7');
    const result = await runPageAction('navigate', {
      page: 'projects',
      project_id: 7,
    });
    expect(goToPage).toHaveBeenCalledWith('projects');
    expect(result).toBe('Highlighted open-project:7 on the projects page.');
    expect(button.scrollIntoView).toHaveBeenCalled();
    expect(document.getElementById('mmu-assistant-spotlight')).not.toBeNull();
  });

  it('show_control opens the control page and outlines it; a click removes the outline', async () => {
    const { goToPage, unregister } = shell('projects');
    cleanup.push(unregister);
    addControl('manifest-add');
    expect(
      await runPageAction('show_control', { control: 'manifest-add' }),
    ).toBe('Highlighted manifest-add on the manifests page.');
    expect(goToPage).toHaveBeenCalledWith('manifests');
    window.dispatchEvent(new Event('pointerdown'));
    expect(document.getElementById('mmu-assistant-spotlight')).toBeNull();
  });

  it('show_control says so when the control is not there, or unknown', async () => {
    vi.useFakeTimers();
    const { unregister } = shell('groups');
    cleanup.push(unregister);
    const pending = runPageAction('show_control', { control: 'new-group' });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toBe(
      'The control new-group is not visible on the groups page.',
    );
    vi.useRealTimers();
    expect(await runPageAction('show_control', { control: 'delete-all' })).toBe(
      'Unknown control delete-all.',
    );
  });

  it('set_page_filters: applied at once on the Annotations page', async () => {
    const { goToPage, unregister } = shell('annotations');
    cleanup.push(unregister);
    const handler = vi.fn();
    cleanup.push(registerAnnotationFilters(handler));
    await runPageAction('set_page_filters', {
      page: 'annotations',
      status: 'draft',
      uncertain: true,
    });
    expect(handler).toHaveBeenCalledWith({ status: 'draft', uncertain: true });
    expect(goToPage).not.toHaveBeenCalled();
  });

  it('set_page_filters: kept until the Annotations page is shown', async () => {
    const { goToPage, unregister } = shell('project');
    cleanup.push(unregister);
    await runPageAction('set_page_filters', {
      page: 'annotations',
      project_ids: [7],
    });
    expect(goToPage).toHaveBeenCalledWith('annotations');
    const handler = vi.fn();
    cleanup.push(registerAnnotationFilters(handler));
    expect(handler).toHaveBeenCalledWith({ project_ids: [7] });
    // Applied once.
    const later = vi.fn();
    cleanup.push(registerAnnotationFilters(later));
    expect(later).not.toHaveBeenCalled();
  });
});
