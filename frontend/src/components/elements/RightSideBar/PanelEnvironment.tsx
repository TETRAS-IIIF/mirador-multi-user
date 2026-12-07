import {
  CacheProvider,
  __unsafe_useEmotionCache as useEmotionCache,
} from '@emotion/react';
import { type Theme, ThemeProvider, useTheme } from '@mui/material';
import { ReactNode, useMemo } from 'react';
import { type PanelWindow, PanelWindowContext } from './panelWindow.ts';

/** MUI's menus, selects, tooltips and dialogs open in the panel's window. */
const withPortalContainer = (outer: Theme, container: HTMLElement): Theme => {
  const components = { ...outer.components } as Record<
    string,
    { defaultProps?: Record<string, unknown> } | undefined
  >;
  for (const name of ['MuiPopover', 'MuiPopper', 'MuiModal']) {
    components[name] = {
      ...components[name],
      defaultProps: { ...components[name]?.defaultProps, container },
    };
  }
  return { ...outer, components } as Theme;
};

/**
 * Around a panel's content, always (moving the panel only changes the
 * values, so its components are re-rendered, never remounted): MUI's
 * styles and portals go to the window the panel is in.
 */
export function PanelEnvironment({
  panelWindow,
  children,
}: {
  panelWindow: PanelWindow | null;
  children: ReactNode;
}) {
  const appCache = useEmotionCache();
  const container = panelWindow?.root ?? null;
  // The app's theme (MUI's default one without a provider).
  const outer = useTheme();
  const theme = useMemo(
    () => (container ? withPortalContainer(outer, container) : outer),
    [outer, container],
  );
  return (
    <PanelWindowContext.Provider value={panelWindow?.win ?? null}>
      <CacheProvider value={panelWindow?.cache ?? appCache}>
        <ThemeProvider theme={theme}>{children}</ThemeProvider>
      </CacheProvider>
    </PanelWindowContext.Provider>
  );
}
