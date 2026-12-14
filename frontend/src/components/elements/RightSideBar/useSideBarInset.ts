import { barWidth } from './sideBarLayout.ts';
import { useSideBarLayout } from './sideBarStore.ts';

/** Strip on the right edge, and the open bar's resize edge and border. */
const STRIP_WIDTH = 52;
const EDGE_AND_BORDER = 6;

/**
 * Width taken on the right by the open side bar (CSS length), 0 when it is
 * closed. On narrow screens the bar is clamped to the window like in
 * RightSideBar.
 */
export function sideBarInset(layout: Parameters<typeof barWidth>[0]): string {
  if (!layout.open) return '0px';
  const width = barWidth(layout);
  return `min(${width + EDGE_AND_BORDER}px, calc(100vw - ${STRIP_WIDTH}px))`;
}

/**
 * Props for a bottom MUI `Drawer`, so that it stops at the side bar instead
 * of going behind it. Follows the bar as it opens, closes or is resized.
 */
export function useSideBarDrawerProps() {
  const inset = sideBarInset(useSideBarLayout());
  return {
    slotProps: { paper: { sx: { right: inset, left: 0 } } },
  } as const;
}
