import { RefObject, useLayoutEffect, useState } from 'react';

/** Below this, the panel scrolls with the page rather than shrinking more. */
const MIN_HEIGHT = 320;

/**
 * Height that makes an element end at the bottom of the window: from its
 * current top to the window's bottom edge, recomputed on scroll and resize.
 * A fixed 100vh is too tall when the element does not start at the top (page
 * padding, toolbar), which pushes its bottom (the message input) out of the
 * window and makes the whole page scroll. Null until measured, or when off.
 */
export function useFitToWindow(
  ref: RefObject<HTMLElement | null>,
  enabled = true,
): number | null {
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!enabled) return;
    const update = () => {
      const element = ref.current;
      if (!element) return;
      const top = Math.max(element.getBoundingClientRect().top, 0);
      const next = Math.max(MIN_HEIGHT, Math.floor(window.innerHeight - top));
      setHeight((prev) => (prev === next ? prev : next));
    };
    update();
    window.addEventListener('resize', update);
    // Capture: the page scrolls in a container, not in the window.
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [ref, enabled]);
  return enabled ? height : null;
}
