import type { AssistantPage } from './api.ts';

/**
 * Page actions the assistant asks for (mmu-agents-backend `navigate`,
 * `set_page_filters`, `show_control`). They only change what the user sees:
 * the user still does every write with their own click.
 *
 * The app shell registers the navigation, the Annotations page its filters;
 * controls are found by their `data-assistant-control` attribute.
 */
export const PAGE_ACTIONS = [
  'navigate',
  'set_page_filters',
  'show_control',
] as const;
export type PageAction = (typeof PAGE_ACTIONS)[number];

export const isPageAction = (action: string): action is PageAction =>
  (PAGE_ACTIONS as readonly string[]).includes(action);

/** Filters of the Annotations page, as the assistant sends them. */
export type AnnotationPageFilters = {
  project_ids?: number[];
  status?: 'draft' | 'published';
  origin?: 'ai' | 'human';
  uncertain?: boolean;
  tags?: string[];
  text?: string;
  /** Assistant batches (runs): the drafts one job or answer wrote. */
  batch_ids?: number[];
  /**
   * The AI confidence filter: `check` ("Check carefully": low or medium),
   * `confident` (high) or `unrated`. The levels themselves are accepted too.
   */
  confidence?: 'check' | 'confident' | 'unrated' | 'low' | 'medium' | 'high';
};

/** The Annotations page's confidence choice for the assistant's value. */
export const confidenceChoiceOf = (
  value: unknown,
): 'check' | 'confident' | 'unrated' | '' => {
  switch (value) {
    case 'check':
    case 'low':
    case 'medium':
      return 'check';
    case 'confident':
    case 'high':
      return 'confident';
    case 'unrated':
      return 'unrated';
    default:
      return '';
  }
};

export interface Navigator {
  /** Shows one of MMU's pages (leaving the open project, if any). */
  goToPage: (page: AssistantPage) => void;
  /** The page shown now; 'project' inside a project. */
  currentPage: () => AssistantPage | 'project';
}

/** Where each control lives, and its attribute value. */
const CONTROLS: Record<string, AssistantPage> = {
  'new-project': 'projects',
  'open-project': 'projects',
  'manifest-add': 'manifests',
  'media-add': 'media',
  'new-group': 'groups',
  'annotation-filters': 'annotations',
  'review-tab': 'annotations',
};

const CONTROL_WAIT_MS = 4000;
const SPOTLIGHT_MS = 5000;

let navigator: Navigator | null = null;
let filterHandler: ((filters: AnnotationPageFilters) => void) | null = null;
let pendingFilters: AnnotationPageFilters | null = null;

/** Called by the app shell. Returns the unregister function. */
export function registerNavigator(value: Navigator) {
  navigator = value;
  return () => {
    if (navigator === value) navigator = null;
  };
}

/**
 * Called by the Annotations page while it is shown. Filters asked for before
 * it was mounted (the assistant navigated there first) are applied now.
 */
export function registerAnnotationFilters(
  handler: (filters: AnnotationPageFilters) => void,
) {
  filterHandler = handler;
  if (pendingFilters) {
    handler(pendingFilters);
    pendingFilters = null;
  }
  return () => {
    if (filterHandler === handler) filterHandler = null;
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function goTo(page: AssistantPage) {
  if (navigator && navigator.currentPage() !== page) navigator.goToPage(page);
}

/**
 * The element, once shown and settled: a page that just opened may still be
 * animating it in (MUI's + buttons grow from nothing).
 */
async function waitForElement(selector: string): Promise<HTMLElement | null> {
  const end = Date.now() + CONTROL_WAIT_MS;
  let last = '';
  for (;;) {
    const element = document.querySelector<HTMLElement>(selector);
    const rect = element?.getBoundingClientRect();
    const now =
      rect && rect.width > 0
        ? `${rect.left},${rect.top},${rect.width},${rect.height}`
        : '';
    if (element && now && now === last) return element;
    if (Date.now() > end) return element && now ? element : null;
    last = now;
    await sleep(150);
  }
}

/** Outlines an element for a few seconds, above the page. */
function spotlight(element: HTMLElement) {
  document.getElementById('mmu-assistant-spotlight')?.remove();
  element.scrollIntoView({ block: 'center', inline: 'nearest' });
  const rect = element.getBoundingClientRect();
  const box = document.createElement('div');
  box.id = 'mmu-assistant-spotlight';
  box.setAttribute('aria-hidden', 'true');
  Object.assign(box.style, {
    position: 'fixed',
    left: `${rect.left - 6}px`,
    top: `${rect.top - 6}px`,
    width: `${rect.width + 12}px`,
    height: `${rect.height + 12}px`,
    border: '3px solid #1976d2',
    borderRadius: '8px',
    boxShadow: '0 0 0 4px rgba(25, 118, 210, 0.25)',
    pointerEvents: 'none',
    zIndex: '10000',
  });
  document.body.appendChild(box);
  const remove = () => box.remove();
  setTimeout(remove, SPOTLIGHT_MS);
  window.addEventListener('pointerdown', remove, { once: true });
}

async function showControl(control: string, projectId?: number) {
  const page = CONTROLS[control];
  if (!page) return `Unknown control ${control}.`;
  goTo(page);
  const value =
    control === 'open-project' && projectId !== undefined
      ? `open-project:${projectId}`
      : control;
  const element = await waitForElement(
    `[data-assistant-control="${CSS.escape(value)}"]`,
  );
  if (!element)
    return `The control ${value} is not visible on the ${page} page.`;
  // A + menu: its button, not the area its actions open into.
  spotlight(element.querySelector<HTMLElement>('.MuiSpeedDial-fab') ?? element);
  return `Highlighted ${value} on the ${page} page.`;
}

/**
 * Shows a batch's drafts in the Annotations page's "To review" list (from a
 * job card or a publish plan), the uncertain ones only if asked.
 */
export const reviewBatchOnPage = (
  projectId: number,
  batchId: number | null,
  uncertain = false,
) =>
  runPageAction('set_page_filters', {
    project_ids: [projectId],
    status: 'draft',
    ...(batchId !== null ? { batch_ids: [batchId] } : {}),
    ...(uncertain ? { uncertain: true } : {}),
  });

/** Runs a page action and returns the text sent back to the assistant. */
export async function runPageAction(
  action: PageAction,
  args: Record<string, unknown>,
): Promise<string> {
  if (!navigator) return 'Page actions are not available here.';
  switch (action) {
    case 'navigate': {
      const page = args.page as AssistantPage;
      if (typeof args.project_id === 'number')
        return showControl('open-project', args.project_id);
      goTo(page);
      return `Opened the ${page} page.`;
    }
    case 'set_page_filters': {
      const { page: _page, ...filters } = args;
      void _page;
      if (filterHandler) filterHandler(filters as AnnotationPageFilters);
      else pendingFilters = filters as AnnotationPageFilters;
      goTo('annotations');
      return 'Set the filters of the Annotations page.';
    }
    case 'show_control':
      return showControl(
        String(args.control),
        typeof args.project_id === 'number' ? args.project_id : undefined,
      );
  }
}
