import createCache, { type EmotionCache } from '@emotion/cache';
import { createContext, useContext } from 'react';

/**
 * A side-bar panel moved to a browser window of its own, IDE style. The
 * panel's React tree stays in the app (same state, same data, same
 * assistant); only its DOM moves to the new window. This file prepares
 * that window: styles, a root element, and what the panel's components
 * need to render there (MUI styles, menus and dialogs, the clipboard).
 */
export interface PanelWindow {
  win: Window;
  /** Where the panel's content goes in the window. */
  root: HTMLElement;
  /** MUI's styles, written in the window's head. */
  cache: EmotionCache;
  /** Stops mirroring the styles and closes the window if still open. */
  close: () => void;
}

export const PanelWindowContext = createContext<Window | null>(null);

/**
 * The window a side-bar panel is shown in: the app's, or the one it was
 * moved to. Use it for what depends on the focused window (the clipboard).
 */
export const usePanelWindow = (): Window =>
  useContext(PanelWindowContext) ?? window;

/** Stylesheets that are not MUI's: Vite's CSS, fonts, react-hot-toast. */
const COPIED_STYLES = 'link[rel="stylesheet"], style:not([data-emotion])';

const isEmotionNode = (node: Node) =>
  node instanceof Element && node.hasAttribute('data-emotion');

/**
 * Copies the app's non-MUI stylesheets into the window, before MUI's, and
 * copies them again when they change (dev reloads, toasts' styles).
 */
function mirrorStyles(from: Document, to: Document): () => void {
  const end = to.createElement('meta');
  end.setAttribute('name', 'mmu-copied-styles-end');
  to.head.appendChild(end);
  let copies: Node[] = [];
  const sync = () => {
    copies.forEach((node) => node.parentNode?.removeChild(node));
    copies = Array.from(from.head.querySelectorAll(COPIED_STYLES)).map((node) =>
      to.head.insertBefore(to.importNode(node, true), end),
    );
  };
  sync();
  const relevant = (record: MutationRecord) => {
    if (record.type === 'childList' && record.target === from.head)
      return [...record.addedNodes, ...record.removedNodes].some(
        (node) => !isEmotionNode(node),
      );
    const element =
      record.target instanceof Element
        ? record.target
        : record.target.parentElement;
    return !element?.closest('[data-emotion]');
  };
  const observer = new MutationObserver((records) => {
    if (records.some(relevant)) sync();
  });
  observer.observe(from.head, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  return () => observer.disconnect();
}

/**
 * Opens (or reuses) the window of a panel, next to the app's window, and
 * prepares it. Null when the browser blocks it: call it from a click.
 */
export function openPanelWindow(
  id: string,
  title: string,
  size: { width: number; height: number },
): PanelWindow | null {
  const left = Math.max(0, window.screenX + window.outerWidth - size.width);
  const top = window.screenY + 60;
  const win = window.open(
    '',
    `mmu-panel-${id}`,
    `popup,width=${size.width},height=${size.height},left=${left},top=${top}`,
  );
  if (!win) return null;
  const doc = win.document;
  // A window left over from an earlier page load: start afresh.
  doc.head.replaceChildren();
  doc.body.replaceChildren();
  doc.title = title;
  doc.documentElement.lang = document.documentElement.lang;
  const base = doc.createElement('base');
  base.href = document.baseURI;
  doc.head.appendChild(base);
  doc.documentElement.style.height = '100%';
  doc.body.style.cssText = 'margin:0;height:100%;';
  const root = doc.createElement('div');
  root.dataset.testid = `panel-window-${id}`;
  root.style.cssText =
    'display:flex;flex-direction:column;height:100%;min-height:0;';
  doc.body.appendChild(root);
  const stopMirror = mirrorStyles(document, doc);
  const cache = createCache({ key: 'mmu-panel', container: doc.head });
  return {
    win,
    root,
    cache,
    close: () => {
      stopMirror();
      if (!win.closed) win.close();
    },
  };
}
