import { useCallback, useEffect, useState } from 'react';

/** The views that show a one-time tip about their shortcuts. */
export type HintId = 'workspace' | 'annotations' | 'review';

const storageKey = (userId: number) => `mmu.shortcutHints.${userId}`;

/** The tips this user has dismissed, kept in this browser. */
export const dismissedHints = (userId: number): HintId[] => {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};

export const dismissHint = (userId: number, hint: HintId) => {
  const dismissed = dismissedHints(userId);
  if (dismissed.includes(hint)) return;
  try {
    localStorage.setItem(
      storageKey(userId),
      JSON.stringify([...dismissed, hint]),
    );
  } catch {
    // Storage full or blocked: the tip comes back next time, nothing worse.
  }
};

/**
 * Tips stay hidden in automated browsers (Playwright sets
 * `navigator.webdriver`), so end-to-end tests see the pages as before.
 */
export const hintsEnabled = () =>
  typeof navigator === 'undefined' || !navigator.webdriver;

/** Whether `hint` is still to show to this user, and how to dismiss it. */
export const useHint = (userId: number, hint: HintId | null) => {
  const [dismissed, setDismissed] = useState(() => dismissedHints(userId));
  useEffect(() => setDismissed(dismissedHints(userId)), [userId]);

  const dismiss = useCallback(() => {
    if (!hint) return;
    dismissHint(userId, hint);
    setDismissed(dismissedHints(userId));
  }, [hint, userId]);

  const visible = Boolean(hint) && hintsEnabled() && !dismissed.includes(hint!);
  return { visible, dismiss };
};
