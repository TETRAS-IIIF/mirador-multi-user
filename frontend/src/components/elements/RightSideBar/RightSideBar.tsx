import {
  DragEvent,
  KeyboardEvent,
  PointerEvent,
  ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import toast, { Toaster } from 'react-hot-toast';
import {
  Box,
  CssBaseline,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import CloseFullscreenIcon from '@mui/icons-material/CloseFullscreen';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import ViewAgendaOutlinedIcon from '@mui/icons-material/ViewAgendaOutlined';
import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined';
import { useTranslation } from 'react-i18next';
import {
  barWidth,
  growOf,
  hidePanel,
  isShown,
  MAX_SPLIT,
  MAX_WIDTH,
  MIN_SPLIT,
  MIN_WIDTH,
  movePanel,
  type PanelId,
  setBarWidth,
  setSplit,
  showPanel,
  slotOf,
  splitOf,
  toggleFold,
  togglePanel,
  toggleSideBySide,
  unfoldedPanels,
} from './sideBarLayout.ts';
import {
  initSideBar,
  updateSideBar,
  useSideBarLayout,
} from './sideBarStore.ts';
import { openPanelWindow, type PanelWindow } from './panelWindow.ts';
import { PanelEnvironment } from './PanelEnvironment.tsx';

export const STRIP_WIDTH = 52;
const DIVIDER = 6;
const SPLIT_STEP = 0.05;
const WIDTH_STEP = 16;

/** A panel of the side bar. New panels are added to the list given to the bar. */
export interface SideBarPanel {
  id: PanelId;
  /** Header title. */
  title: string;
  icon: ReactNode;
  /** Strip button label while the panel is hidden, and while shown. */
  showLabel: string;
  hideLabel: string;
  /** Shortcut shown in the strip button's tooltip. */
  shortcut?: string;
  /** Under the panel's strip button (badges, job status). */
  stripExtra?: ReactNode;
  /** Mounted the first time the panel is shown, then kept (hidden or not). */
  content: ReactNode;
}

interface RightSideBarProps {
  panels: SideBarPanel[];
}

/**
 * The right side bar, IDE style: a strip on the right edge with a button
 * per panel, and the panels shown, as many as wanted, stacked or side by
 * side, with a draggable divider between them. Each panel folds to its
 * header; dragging a header onto another panel moves the panel there.
 * Panels are never remounted once shown: a hidden or moved panel keeps its
 * state (the assistant's conversation goes on). Any panel can also move to
 * a browser window of its own, and comes back to the bar when
 * that window is closed: its content is rendered in a portal whose element
 * moves between the bar and the window.
 */
export function RightSideBar({ panels }: RightSideBarProps) {
  const { t } = useTranslation();
  const layout = useSideBarLayout();
  const ids = panels.map((panel) => panel.id).join(',');
  const [ready, setReady] = useState(false);
  const [mounted, setMounted] = useState<PanelId[]>([]);
  const [dragging, setDragging] = useState<PanelId | null>(null);
  /** Panels moved to a window of their own. */
  const [windows, setWindows] = useState<Record<PanelId, PanelWindow>>({});
  const windowsRef = useRef(windows);
  windowsRef.current = windows;
  /** Per panel: the element its content is rendered in, and its place in the bar. */
  const contents = useRef(new Map<PanelId, HTMLDivElement>());
  const frames = useRef(new Map<PanelId, HTMLElement>());
  const outlets = useRef(new Map<PanelId, HTMLElement>());
  const contentOf = (id: PanelId) => {
    let element = contents.current.get(id);
    if (!element) {
      element = document.createElement('div');
      element.style.cssText =
        'display:flex;flex-direction:column;flex:1;min-height:0;min-width:0;height:100%;';
      contents.current.set(id, element);
    }
    return element;
  };

  /** The panel's window is gone (closed by the user or by the bar). */
  const dock = useCallback((id: PanelId, show = true) => {
    const panelWindow = windowsRef.current[id];
    if (!panelWindow) return;
    const rest = { ...windowsRef.current };
    delete rest[id];
    windowsRef.current = rest;
    setWindows(rest);
    panelWindow.close();
    if (show) updateSideBar((current) => showPanel(current, id));
  }, []);

  const popOut = (panel: SideBarPanel) => {
    const panelWindow = openPanelWindow(panel.id, panel.title, {
      width: Math.max(MIN_WIDTH, layout.width),
      height: Math.max(400, Math.min(900, window.outerHeight - 120)),
    });
    if (!panelWindow) {
      toast.error(t('sideBar.popOutBlocked'));
      return;
    }
    panelWindow.win.addEventListener('pagehide', () => dock(panel.id));
    windowsRef.current = { ...windowsRef.current, [panel.id]: panelWindow };
    setWindows(windowsRef.current);
    updateSideBar((current) => hidePanel(current, panel.id));
  };

  // Each panel's content goes to its window, or to its place in the bar.
  useLayoutEffect(() => {
    contents.current.forEach((element, id) => {
      const target = windows[id]?.root ?? outlets.current.get(id);
      if (target && element.parentNode !== target) target.appendChild(element);
    });
  });

  // A panel asked to show while it has its window: its window comes forward.
  useEffect(() => {
    for (const id of layout.slots) {
      if (!windows[id]) continue;
      updateSideBar((current) => hidePanel(current, id));
      windows[id].win.focus();
    }
  }, [layout, windows]);

  // Window titles follow the panels' (counts change).
  useEffect(() => {
    for (const panel of panels) {
      const panelWindow = windows[panel.id];
      if (panelWindow && !panelWindow.win.closed)
        panelWindow.win.document.title = panel.title;
    }
  }, [panels, windows]);

  // Closed without "pagehide" (some browsers): checked once a second.
  // The app's page goes away, or the bar does: the windows close.
  const hasWindows = Object.keys(windows).length > 0;
  useEffect(() => {
    if (!hasWindows) return;
    const timer = window.setInterval(() => {
      for (const [id, panelWindow] of Object.entries(windowsRef.current))
        if (panelWindow.win.closed) dock(id);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasWindows, dock]);
  useEffect(() => {
    const closeAll = () =>
      Object.values(windowsRef.current).forEach((panelWindow) =>
        panelWindow.close(),
      );
    window.addEventListener('pagehide', closeAll);
    return () => {
      window.removeEventListener('pagehide', closeAll);
      closeAll();
    };
  }, []);

  useEffect(() => {
    initSideBar(ids ? ids.split(',') : []);
    setReady(true);
  }, [ids]);

  useEffect(() => {
    const shown = panels
      .map((panel) => panel.id)
      .filter((id) => isShown(layout, id) && !mounted.includes(id));
    if (shown.length) setMounted((prev) => [...prev, ...shown]);
  }, [layout, panels, mounted]);

  const { open, slots, sideBySide } = layout;
  const several = open && slots.length > 1;
  const isFolded = (id: PanelId) => layout.folded.includes(id);
  // A divider between each unfolded panel and the next unfolded one.
  const unfolded = open ? unfoldedPanels(layout) : [];
  const dividers = unfolded
    .slice(1)
    .map((second, index) => ({ first: unfolded[index], second }));
  const width = barWidth(layout);

  // A divider: dragged with the pointer, or moved with the arrow keys.
  const onDividerPointerDown = (
    event: PointerEvent<HTMLDivElement>,
    first: PanelId,
    second: PanelId,
  ) => {
    const before = frames.current.get(first)?.getBoundingClientRect();
    const after = frames.current.get(second)?.getBoundingClientRect();
    if (!before || !after) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    const start = sideBySide ? event.clientX : event.clientY;
    const size = sideBySide ? before.width : before.height;
    const total = size + (sideBySide ? after.width : after.height);
    const move = (moveEvent: globalThis.PointerEvent) => {
      const position = sideBySide ? moveEvent.clientX : moveEvent.clientY;
      const split = (size + position - start) / total;
      if (Number.isFinite(split))
        updateSideBar((current) => setSplit(current, first, second, split));
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const onDividerKey = (
    event: KeyboardEvent<HTMLDivElement>,
    first: PanelId,
    second: PanelId,
  ) => {
    const less = sideBySide ? 'ArrowLeft' : 'ArrowUp';
    const more = sideBySide ? 'ArrowRight' : 'ArrowDown';
    const now = splitOf(layout, first, second);
    let split: number | null = null;
    if (event.key === less) split = now - SPLIT_STEP;
    else if (event.key === more) split = now + SPLIT_STEP;
    else if (event.key === 'Home') split = 0;
    else if (event.key === 'End') split = 1;
    if (split === null) return;
    event.preventDefault();
    const next = split;
    updateSideBar((current) => setSplit(current, first, second, next));
  };

  // The bar's left edge: resizes the bar.
  const onEdgePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    const startX = event.clientX;
    const startWidth = width;
    const move = (moveEvent: globalThis.PointerEvent) =>
      updateSideBar((current) =>
        setBarWidth(current, startWidth + startX - moveEvent.clientX),
      );
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const onEdgeKey = (event: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (event.key === 'ArrowLeft') next = width + WIDTH_STEP;
    else if (event.key === 'ArrowRight') next = width - WIDTH_STEP;
    else if (event.key === 'Home') next = MIN_WIDTH;
    else if (event.key === 'End') next = MAX_WIDTH;
    if (next === null) return;
    event.preventDefault();
    const value = next;
    updateSideBar((current) => setBarWidth(current, value));
  };

  const dropOn = (slot: number) => ({
    onDragOver: (event: DragEvent) => {
      if (dragging === null || slots[slot] === dragging) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    },
    onDrop: (event: DragEvent) => {
      if (dragging === null) return;
      event.preventDefault();
      const id = dragging;
      setDragging(null);
      updateSideBar((current) => movePanel(current, id, slot));
    },
  });

  const titleOf = (id: PanelId) =>
    panels.find((panel) => panel.id === id)?.title ?? id;

  return (
    <Box
      data-testid="side-bar"
      sx={{
        display: 'flex',
        flexShrink: 0,
        height: '100vh',
        // Narrow screens: the open bar covers the page instead of shrinking it.
        position: { xs: open ? 'fixed' : 'static', md: 'static' },
        right: 0,
        top: 0,
        zIndex: (theme) => theme.zIndex.drawer + 1,
        bgcolor: 'background.paper',
        borderLeft: 1,
        borderColor: 'divider',
      }}
    >
      {open && (
        <Box
          role="separator"
          aria-orientation="vertical"
          aria-label={t('sideBar.resize')}
          aria-valuenow={width}
          aria-valuemin={MIN_WIDTH}
          aria-valuemax={MAX_WIDTH}
          tabIndex={0}
          data-testid="side-bar-edge"
          onPointerDown={onEdgePointerDown}
          onKeyDown={onEdgeKey}
          sx={{
            width: 5,
            flexShrink: 0,
            cursor: 'col-resize',
            '&:hover, &:focus-visible': { bgcolor: 'primary.light' },
            outline: 'none',
          }}
        />
      )}
      <Box
        data-testid="side-bar-slots"
        sx={{
          display: open && ready ? 'flex' : 'none',
          flexDirection: sideBySide ? 'row' : 'column',
          width: {
            xs: `min(${width}px, calc(100vw - ${STRIP_WIDTH + 5}px))`,
            md: width,
          },
          height: '100%',
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
        {panels
          .filter((panel) => mounted.includes(panel.id))
          .map((panel) => {
            const slot = slotOf(layout, panel.id);
            const shown = open && slot !== null;
            const folded = isFolded(panel.id);
            const moves =
              several && slot !== null
                ? [
                    {
                      to: slot - 1,
                      label: sideBySide ? 'sideBar.moveLeft' : 'sideBar.moveUp',
                      Icon: sideBySide ? ArrowBackIcon : ArrowUpwardIcon,
                    },
                    {
                      to: slot + 1,
                      label: sideBySide
                        ? 'sideBar.moveRight'
                        : 'sideBar.moveDown',
                      Icon: sideBySide ? ArrowForwardIcon : ArrowDownwardIcon,
                    },
                  ].filter(({ to }) => to >= 0 && to < slots.length)
                : [];
            const vertical = sideBySide && folded;
            return (
              <Box
                key={panel.id}
                ref={(node: HTMLElement | null) => {
                  if (node) frames.current.set(panel.id, node);
                  else frames.current.delete(panel.id);
                }}
                data-testid={`side-panel-${panel.id}`}
                data-slot={slot ?? ''}
                data-folded={folded}
                {...(slot !== null ? dropOn(slot) : {})}
                sx={{
                  // Dividers take the odd places, between the panels.
                  order: slot === null ? undefined : 2 * slot,
                  flex: !shown
                    ? undefined
                    : folded
                      ? '0 0 auto'
                      : `${growOf(layout, panel.id)} 1 0`,
                  display: shown ? 'flex' : 'none',
                  flexDirection: vertical ? 'row' : 'column',
                  minHeight: 0,
                  minWidth: 0,
                  overflow: 'hidden',
                  outline:
                    dragging !== null && dragging !== panel.id
                      ? '2px dashed'
                      : 'none',
                  outlineColor: 'primary.main',
                  outlineOffset: -2,
                }}
              >
                <Stack
                  direction={vertical ? 'column' : 'row'}
                  draggable
                  data-testid={`side-panel-header-${panel.id}`}
                  onDragStart={(event) => {
                    try {
                      event.dataTransfer?.setData('text/plain', panel.title);
                      if (event.dataTransfer)
                        event.dataTransfer.effectAllowed = 'move';
                    } catch {
                      // Some browsers refuse data here: the drag still works.
                    }
                    setDragging(panel.id);
                  }}
                  onDragEnd={() => setDragging(null)}
                  sx={{
                    alignItems: 'center',
                    flexShrink: 0,
                    gap: 0.25,
                    px: vertical ? 0 : 0.5,
                    py: vertical ? 0.5 : 0,
                    minHeight: 32,
                    width: vertical ? 32 : 'auto',
                    bgcolor: 'action.hover',
                    borderBottom: vertical ? 0 : 1,
                    borderRight: vertical ? 1 : 0,
                    borderColor: 'divider',
                    cursor: 'grab',
                    userSelect: 'none',
                    '& .MuiIconButton-root': { p: 0.5 },
                  }}
                >
                  <DragIndicatorIcon
                    fontSize="small"
                    sx={{ color: 'text.disabled' }}
                  />
                  <IconButton
                    size="small"
                    aria-expanded={!folded}
                    aria-label={t(folded ? 'sideBar.unfold' : 'sideBar.fold', {
                      title: panel.title,
                    })}
                    onClick={() =>
                      updateSideBar((current) => toggleFold(current, panel.id))
                    }
                  >
                    {folded ? (
                      <ChevronRightIcon fontSize="small" />
                    ) : (
                      <ExpandMoreIcon fontSize="small" />
                    )}
                  </IconButton>
                  <Typography
                    variant="overline"
                    noWrap
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      lineHeight: 1.5,
                      fontWeight: 600,
                      ...(vertical
                        ? { writingMode: 'vertical-rl', py: 1 }
                        : {}),
                    }}
                  >
                    {panel.title}
                  </Typography>
                  {moves.map(({ to, label, Icon }) => (
                    <Tooltip
                      key={label}
                      title={t(label, { title: panel.title })}
                    >
                      <IconButton
                        size="small"
                        aria-label={t(label, { title: panel.title })}
                        onClick={() =>
                          updateSideBar((current) =>
                            movePanel(current, panel.id, to),
                          )
                        }
                      >
                        <Icon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  ))}
                  <Tooltip title={t('sideBar.popOut', { title: panel.title })}>
                    <IconButton
                      size="small"
                      aria-label={t('sideBar.popOut', {
                        title: panel.title,
                      })}
                      onClick={() => popOut(panel)}
                    >
                      <OpenInNewIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title={panel.hideLabel}>
                    <IconButton
                      size="small"
                      aria-label={panel.hideLabel}
                      onClick={() =>
                        updateSideBar((current) => hidePanel(current, panel.id))
                      }
                    >
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </Stack>
                <Box
                  ref={(node: HTMLElement | null) => {
                    if (node) outlets.current.set(panel.id, node);
                    else outlets.current.delete(panel.id);
                  }}
                  sx={{
                    display: folded ? 'none' : 'flex',
                    flexDirection: 'column',
                    flex: 1,
                    minHeight: 0,
                    minWidth: 0,
                    overflow: 'hidden',
                  }}
                />
              </Box>
            );
          })}
        {dividers.map(({ first, second }) => (
          <Box
            key={`${first}/${second}`}
            role="separator"
            aria-orientation={sideBySide ? 'vertical' : 'horizontal'}
            aria-label={t('sideBar.divider', {
              first: titleOf(first),
              second: titleOf(second),
            })}
            aria-valuenow={Math.round(splitOf(layout, first, second) * 100)}
            aria-valuemin={MIN_SPLIT * 100}
            aria-valuemax={MAX_SPLIT * 100}
            tabIndex={0}
            data-testid="side-bar-divider"
            onPointerDown={(event) =>
              onDividerPointerDown(event, first, second)
            }
            onKeyDown={(event) => onDividerKey(event, first, second)}
            sx={{
              order: 2 * slots.indexOf(second) - 1,
              flex: `0 0 ${DIVIDER}px`,
              cursor: sideBySide ? 'col-resize' : 'row-resize',
              bgcolor: 'divider',
              outline: 'none',
              '&:hover, &:focus-visible': { bgcolor: 'primary.light' },
            }}
          />
        ))}
      </Box>
      <Stack
        data-testid="side-bar-strip"
        spacing={1}
        sx={{
          width: STRIP_WIDTH,
          flexShrink: 0,
          pt: 1.5,
          pb: 1.5,
          alignItems: 'center',
          borderLeft: open ? 1 : 0,
          borderColor: 'divider',
        }}
      >
        {panels.map((panel) => {
          const inWindow = Boolean(windows[panel.id]);
          const shown = inWindow || isShown(layout, panel.id);
          const label = inWindow
            ? t('sideBar.focusWindow', { title: panel.title })
            : shown
              ? panel.hideLabel
              : panel.showLabel;
          return (
            <Stack key={panel.id} spacing={1} sx={{ alignItems: 'center' }}>
              <Tooltip
                title={panel.shortcut ? `${label} (${panel.shortcut})` : label}
                placement="left"
              >
                <IconButton
                  color={shown ? 'primary' : 'default'}
                  aria-label={label}
                  aria-pressed={shown}
                  onClick={() =>
                    inWindow
                      ? windows[panel.id].win.focus()
                      : updateSideBar((current) =>
                          togglePanel(current, panel.id),
                        )
                  }
                  sx={{
                    borderRadius: 1,
                    bgcolor: shown ? 'action.selected' : undefined,
                  }}
                >
                  {panel.icon}
                </IconButton>
              </Tooltip>
              {panel.stripExtra}
            </Stack>
          );
        })}
        <Box sx={{ flex: 1 }} />
        {several && (
          <Tooltip
            title={t(sideBySide ? 'sideBar.stacked' : 'sideBar.sideBySide')}
            placement="left"
          >
            <IconButton
              aria-label={t(
                sideBySide ? 'sideBar.stacked' : 'sideBar.sideBySide',
              )}
              onClick={() => updateSideBar(toggleSideBySide)}
            >
              {sideBySide ? (
                <ViewAgendaOutlinedIcon />
              ) : (
                <ViewColumnOutlinedIcon />
              )}
            </IconButton>
          </Tooltip>
        )}
      </Stack>
      {panels
        .filter((panel) => mounted.includes(panel.id))
        .map((panel) => {
          const panelWindow = windows[panel.id] ?? null;
          return createPortal(
            <PanelEnvironment panelWindow={panelWindow}>
              {panelWindow && (
                <PanelWindowHeader
                  title={panel.title}
                  onDock={() => dock(panel.id)}
                />
              )}
              {panel.content}
            </PanelEnvironment>,
            contentOf(panel.id),
            panel.id,
          );
        })}
    </Box>
  );
}

/**
 * On top of a panel in its own window: the app's base styles and toasts
 * there, its title, and the way back to the bar.
 */
function PanelWindowHeader({
  title,
  onDock,
}: {
  title: string;
  onDock: () => void;
}) {
  const { t } = useTranslation();
  const label = t('sideBar.dock', { title });
  return (
    <>
      <CssBaseline />
      <Toaster />
      <Stack
        direction="row"
        sx={{
          alignItems: 'center',
          flexShrink: 0,
          gap: 0.5,
          px: 1,
          minHeight: 32,
          bgcolor: 'action.hover',
          borderBottom: 1,
          borderColor: 'divider',
        }}
      >
        <Typography
          variant="overline"
          noWrap
          sx={{ flex: 1, minWidth: 0, lineHeight: 1.5, fontWeight: 600 }}
        >
          {title}
        </Typography>
        <Tooltip title={label}>
          <IconButton size="small" aria-label={label} onClick={onDock}>
            <CloseFullscreenIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
    </>
  );
}
