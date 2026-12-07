import { t } from 'i18next';

/**
 * The assistant points at a control of MMU's interface (mmu-agents-backend
 * `highlight_control`, SSE event `highlight`): a pulsing outline around it
 * and a short message beside it. Nothing is clicked, focus stays where it is.
 *
 * Controls carry `data-assistant-target="<id>"`. The ids are the backend's
 * `HIGHLIGHT_TARGETS` (src/assistant/tools.ts): keep both lists in step.
 */
export const HIGHLIGHT_TARGETS = [
  'nav.projects',
  'nav.manifests',
  'nav.media',
  'nav.groups',
  'nav.annotations',
  'nav.settings',
  'project.save',
  'project.snapshot',
  'review.open',
  'search.open',
  'shortcuts.open',
  'assistant.jobs',
  'assistant.region',
  'assistant.new',
] as const;
export type HighlightTarget = (typeof HIGHLIGHT_TARGETS)[number];

export const isHighlightTarget = (value: unknown): value is HighlightTarget =>
  typeof value === 'string' &&
  (HIGHLIGHT_TARGETS as readonly string[]).includes(value);

/** How long the outline and its message stay without a click. */
export const HIGHLIGHT_MS = 8000;
/** The backend sends at most this many characters. */
const MESSAGE_MAX = 160;

const OUTLINE_ID = 'mmu-assistant-highlight';
const POPOVER_ID = 'mmu-assistant-highlight-message';
const LIVE_ID = 'mmu-assistant-highlight-live';
const STYLE_ID = 'mmu-assistant-highlight-style';

const STYLE = `
@keyframes mmu-assistant-pulse {
  0%, 100% { box-shadow: 0 0 0 4px rgba(25, 118, 210, 0.35); }
  50% { box-shadow: 0 0 0 10px rgba(25, 118, 210, 0.08); }
}
#${OUTLINE_ID} { animation: mmu-assistant-pulse 1.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  #${OUTLINE_ID} { animation: none; }
}
`;

let dismissCurrent: (() => void) | null = null;

/** The first matching control that is on screen (it has a size). */
function visibleTarget(target: HighlightTarget): HTMLElement | null {
  const elements = document.querySelectorAll<HTMLElement>(
    `[data-assistant-target="${CSS.escape(target)}"]`,
  );
  for (const element of elements) {
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return element;
  }
  return null;
}

/** A polite live region, kept in the page so screen readers announce changes. */
function liveRegion() {
  let live = document.getElementById(LIVE_ID);
  if (!live) {
    live = document.createElement('div');
    live.id = LIVE_ID;
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    Object.assign(live.style, {
      position: 'absolute',
      width: '1px',
      height: '1px',
      overflow: 'hidden',
      clip: 'rect(0 0 0 0)',
      whiteSpace: 'nowrap',
    });
    document.body.appendChild(live);
  }
  return live;
}

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLE;
  document.head.appendChild(style);
}

/** Removes the current outline and message, if any. */
export function dismissHighlight() {
  dismissCurrent?.();
}

/**
 * Outlines the control `target` with `message` beside it. Returns false (and
 * shows nothing) for an unknown target or a control that is not on screen.
 */
export function highlightControl(target: unknown, message?: unknown): boolean {
  if (!isHighlightTarget(target)) return false;
  const element = visibleTarget(target);
  if (!element) return false;
  dismissHighlight();
  ensureStyle();

  element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });

  const text =
    (typeof message === 'string' && message.trim().slice(0, MESSAGE_MAX)) ||
    t('assistantHighlight.here');

  const outline = document.createElement('div');
  outline.id = OUTLINE_ID;
  outline.setAttribute('aria-hidden', 'true');
  outline.setAttribute('data-testid', 'assistant-highlight');
  Object.assign(outline.style, {
    position: 'fixed',
    border: '3px solid #1976d2',
    borderRadius: '8px',
    pointerEvents: 'none',
    zIndex: '10000',
  });

  // Seen, not focused: screen readers get the text from the live region.
  const popover = document.createElement('div');
  popover.id = POPOVER_ID;
  popover.setAttribute('aria-hidden', 'true');
  popover.setAttribute('data-testid', 'assistant-highlight-message');
  popover.textContent = text;
  Object.assign(popover.style, {
    position: 'fixed',
    maxWidth: '280px',
    padding: '6px 10px',
    borderRadius: '6px',
    background: '#1976d2',
    color: '#fff',
    font: '14px/1.4 Roboto, Helvetica, Arial, sans-serif',
    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.3)',
    whiteSpace: 'normal',
    pointerEvents: 'none',
    zIndex: '10001',
  });

  const place = () => {
    const rect = element.getBoundingClientRect();
    Object.assign(outline.style, {
      left: `${rect.left - 6}px`,
      top: `${rect.top - 6}px`,
      width: `${rect.width + 12}px`,
      height: `${rect.height + 12}px`,
    });
    // Beside the control when there is room on the right, else below it.
    const width = Math.min(280, window.innerWidth - 16);
    const right = rect.right + 14;
    const beside = right + width <= window.innerWidth;
    const left = beside
      ? right
      : Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const top = beside ? rect.top : rect.bottom + 12;
    Object.assign(popover.style, { left: `${left}px`, top: `${top}px` });
  };
  place();
  document.body.appendChild(outline);
  document.body.appendChild(popover);
  liveRegion().textContent = text;

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') dismiss();
  };
  const timer = window.setTimeout(() => dismiss(), HIGHLIGHT_MS);
  const dismiss = () => {
    window.clearTimeout(timer);
    outline.remove();
    popover.remove();
    window.removeEventListener('pointerdown', dismiss, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', place, true);
    window.removeEventListener('resize', place);
    if (dismissCurrent === dismiss) dismissCurrent = null;
  };
  dismissCurrent = dismiss;
  window.addEventListener('pointerdown', dismiss, true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
  return true;
}
