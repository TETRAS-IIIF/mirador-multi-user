import * as React from 'react';
import { JsonEditor } from 'json-edit-react';
import useUndo from 'use-undo';
import {
  AppBar,
  Box,
  Button,
  Dialog,
  GlobalStyles,
  IconButton,
  TextField,
  Toolbar,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import FullscreenIcon from '@mui/icons-material/Fullscreen';
import FullscreenExitIcon from '@mui/icons-material/FullscreenExit';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import SortIcon from '@mui/icons-material/Sort';
import SearchIcon from '@mui/icons-material/Search';

type JSONPrimitive = string | number | boolean | null;
export type JSONValue =
  JSONPrimitive | { [k: string]: JSONValue } | JSONValue[];

function sortKeysDeep<T>(value: T): T {
  if (Array.isArray(value))
    return value.map((v) => sortKeysDeep(v)) as unknown as T;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted = Object.keys(obj)
      .sort((a, b) => a.localeCompare(b))
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = sortKeysDeep(obj[key]);
        return acc;
      }, {});
    return sorted as unknown as T;
  }
  return value;
}

type Props = {
  initialData: object;
  startCollapsed?: boolean;
  fullscreenMode?: 'dialog' | 'browser';
  title?: string;
  onUpdate?: (data: { newData: any }) => Promise<void> | void;
  /** Extra buttons in the toolbar, given the JSON shown. */
  toolbarExtra?: (data: JSONValue) => React.ReactNode;
  /**
   * Shown under the editor, given the JSON shown and a function that opens
   * the editor at a JSON Pointer (RFC 6901).
   */
  footer?: (
    data: JSONValue,
    showPath: (pointer: string) => void,
  ) => React.ReactNode;
};

/** Keys of a JSON Pointer, numbers for array indexes. */
const pointerPath = (pointer: string, root: JSONValue): (string | number)[] => {
  const path: (string | number)[] = [];
  let node: JSONValue | undefined = root;
  for (const raw of pointer.split('/').slice(1)) {
    const key = raw.replace(/~1/g, '/').replace(/~0/g, '~');
    const index: string | number =
      Array.isArray(node) && /^\d+$/.test(key) ? Number(key) : key;
    path.push(index);
    node =
      node && typeof node === 'object'
        ? (node as Record<string | number, JSONValue>)[index]
        : undefined;
  }
  return path;
};

/** The longest beginning of `path` that exists in `root`. */
const existingPath = (
  path: (string | number)[],
  root: JSONValue,
): (string | number)[] => {
  let node: JSONValue | undefined = root;
  const found: (string | number)[] = [];
  for (const key of path) {
    if (!node || typeof node !== 'object') break;
    const next: JSONValue | undefined = (
      node as Record<string | number, JSONValue>
    )[key];
    if (next === undefined) break;
    found.push(key);
    node = next;
  }
  return found;
};

export default function JsonEditorWithControls({
  initialData,
  startCollapsed = true,
  fullscreenMode = 'dialog',
  title = 'JSON editor',
  onUpdate,
  toolbarExtra,
  footer,
}: Readonly<Props>) {
  const { t } = useTranslation();

  // Sorted once: a project's workspace can be large, and the argument of
  // useUndo would otherwise be computed again on every render.
  const [sortedInitialData] = React.useState<JSONValue>(() =>
    sortKeysDeep(initialData as JSONValue),
  );
  const [
    { past, present: data, future },
    { set: setData, undo: undoState, redo: redoState, canUndo, canRedo },
  ] = useUndo<JSONValue>(sortedInitialData);

  // Undo and redo save the restored tree, so the server matches the screen.
  const undo = React.useCallback(() => {
    if (!canUndo) return;
    const previous = past[past.length - 1];
    undoState();
    void onUpdate?.({ newData: previous });
  }, [canUndo, past, undoState, onUpdate]);

  const redo = React.useCallback(() => {
    if (!canRedo) return;
    const next = future[0];
    redoState();
    void onUpdate?.({ newData: next });
  }, [canRedo, future, redoState, onUpdate]);

  // null until "Collapse all" or "Expand all" is clicked: the first render
  // folds the tree through the editor's `collapse` prop. Folding it through a
  // trigger instead first draws every node, which froze the browser on a
  // large project workspace.
  const [allCollapsed, setAllCollapsed] = React.useState<boolean | null>(null);
  const [searchTerm, setSearchTerm] = React.useState('');

  type JsonEditorProps = React.ComponentProps<typeof JsonEditor>;
  type Triggers = NonNullable<JsonEditorProps['externalTriggers']>;
  const [shownPath, setShownPath] = React.useState<Triggers | null>(null);
  const externalTriggers = React.useMemo<Triggers | undefined>(() => {
    if (shownPath) return shownPath;
    if (allCollapsed === null) return undefined;
    return {
      collapse: [{ path: [], collapsed: allCollapsed, includeChildren: true }],
    };
  }, [allCollapsed, shownPath]);

  /**
   * Opens the tree down to a JSON Pointer, the rest folded, and edits the
   * value there when it exists and is not a list or an object.
   */
  const showPath = React.useCallback(
    (pointer: string) => {
      const path = existingPath(pointerPath(pointer, data), data);
      let node: JSONValue | undefined = data;
      for (const key of path) {
        node = (node as Record<string | number, JSONValue>)[key];
      }
      const isLeaf = node === null || typeof node !== 'object';
      setSearchTerm('');
      setShownPath({
        collapse: [
          { path: [], collapsed: true, includeChildren: true },
          { path: [], collapsed: false, includeChildren: false },
          ...path.slice(0, isLeaf ? -1 : undefined).map((_, i, all) => ({
            path: all.slice(0, i + 1),
            collapsed: false,
            includeChildren: false,
          })),
        ],
        ...(isLeaf && path.length ? { edit: { path } } : {}),
      });
    },
    [data],
  );

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  const toggleFullscreen = async () => {
    if (fullscreenMode === 'dialog') {
      setDialogOpen((v) => !v);
      return;
    }

    const el = containerRef.current;
    if (!el) return;

    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await el.requestFullscreen();
    }
  };

  // Undo/redo keys only act on the editor: the handler sits on the editor's
  // own tree (React events also bubble out of the fullscreen dialog), and
  // text fields keep their native undo.
  const onKeyDown = (e: React.KeyboardEvent) => {
    const isMod = e.ctrlKey || e.metaKey;
    if (!isMod) return;
    const target = e.target as HTMLElement;
    if (
      target.isContentEditable ||
      target.closest('input, textarea, select, [contenteditable="true"]')
    ) {
      return;
    }

    const key = e.key.toLowerCase();
    if (key === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        redo();
      } else {
        undo();
      }
    } else if (key === 'y' && canRedo) {
      e.preventDefault();
      redo();
    }
  };

  const sortCurrent = async () => {
    const sorted = sortKeysDeep(data) as JSONValue;
    setData(sorted);
    await onUpdate?.({ newData: sorted });
  };
  const expandAll = () => {
    setShownPath(null);
    setAllCollapsed(false);
  };
  const collapseAll = () => {
    setShownPath(null);
    setAllCollapsed(true);
  };
  const exitDialog = () => setDialogOpen(false);

  const handleSetData = React.useCallback(
    async (next: unknown) => {
      const nextJson = next as JSONValue;
      setData(nextJson);
      await onUpdate?.({ newData: nextJson });
    },
    [setData, onUpdate],
  );

  const footerNode = footer && (
    <Box
      sx={{
        borderTop: 1,
        borderColor: 'divider',
        p: 1,
        maxHeight: '40%',
        overflowY: 'auto',
        flexShrink: 0,
      }}
    >
      {footer(data, showPath)}
    </Box>
  );

  const fullscreenIcon = (() => {
    if (fullscreenMode === 'dialog') {
      return dialogOpen ? <FullscreenExitIcon /> : <FullscreenIcon />;
    }
    return document.fullscreenElement ? (
      <FullscreenExitIcon />
    ) : (
      <FullscreenIcon />
    );
  })();

  const editor = (
    <Box
      // Focusable, so that a click in the tree gives it the undo/redo keys.
      tabIndex={-1}
      data-testid="json-editor-area"
      sx={{
        outline: 'none',
        position: 'relative',
        flex: 1,
        minHeight: 0,
        width: '100%',
        overflow: 'auto',
        p: 1,
        display: 'flex',
        '& .jer-container': {
          maxWidth: 'none !important',
          width: '100% !important',
        },
        '& .json-edit-react': {
          width: '100%',
          height: '100%',
        },
      }}
    >
      {/* The editor always holds the full tree and filters it itself, so an
          edit made while searching keeps the entries the search hides. */}
      <JsonEditor
        data={data}
        setData={handleSetData}
        searchText={searchTerm}
        searchFilter="all"
        // Root open, everything below folded: only the top level is drawn.
        collapse={startCollapsed ? 1 : false}
        externalTriggers={externalTriggers}
        maxWidth="none"
        minWidth={0}
      />
    </Box>
  );

  return (
    <Box
      ref={containerRef}
      onKeyDown={onKeyDown}
      sx={{
        border: 1,
        borderColor: 'divider',
        borderRadius: 2,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 320,
        height: '100%',
        width: '100%',
        '&:fullscreen': { width: '100vw', height: '100vh' },
      }}
    >
      <GlobalStyles
        styles={{
          '.jer-container': {
            maxWidth: 'none !important',
            width: '100% !important',
            height: '100% !important',
          },
          '.json-edit-react': { width: '100%', height: '100%' },
        }}
      />

      <AppBar position="static" color="default" elevation={0}>
        <Toolbar variant="dense" sx={{ gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="subtitle2" sx={{ flex: 1, minWidth: 120 }}>
            {t('jsonEditor.title', { defaultValue: title })}
          </Typography>

          <TextField
            size="small"
            placeholder={t('jsonEditor.search', { defaultValue: 'Search...' })}
            slotProps={{
              input: {
                startAdornment: (
                  <SearchIcon fontSize="small" sx={{ mr: 0.5 }} />
                ),
              },
            }}
            sx={{ width: 200 }}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />

          <Button startIcon={<SortIcon />} onClick={sortCurrent}>
            {t('jsonEditor.sortKeys', { defaultValue: 'Sort keys' })}
          </Button>

          <IconButton
            onClick={collapseAll}
            title={t('jsonEditor.collapseAll', {
              defaultValue: 'Collapse all',
            })}
          >
            <UnfoldLessIcon />
          </IconButton>
          <IconButton
            onClick={expandAll}
            title={t('jsonEditor.expandAll', { defaultValue: 'Expand all' })}
          >
            <UnfoldMoreIcon />
          </IconButton>
          <IconButton
            onClick={undo}
            disabled={!canUndo}
            title={t('jsonEditor.undo', { defaultValue: 'Undo' })}
          >
            <UndoIcon />
          </IconButton>
          <IconButton
            onClick={redo}
            disabled={!canRedo}
            title={t('jsonEditor.redo', { defaultValue: 'Redo' })}
          >
            <RedoIcon />
          </IconButton>

          {toolbarExtra?.(data)}

          <IconButton
            onClick={toggleFullscreen}
            title={t('jsonEditor.fullscreen', { defaultValue: 'Fullscreen' })}
          >
            {fullscreenIcon}
          </IconButton>
        </Toolbar>
      </AppBar>

      {fullscreenMode === 'dialog' ? (
        <>
          {!dialogOpen && editor}
          {!dialogOpen && footerNode}
          <Dialog
            fullScreen
            open={dialogOpen}
            onClose={exitDialog}
            slotProps={{
              paper: {
                sx: {
                  display: 'flex',
                  flexDirection: 'column',
                  height: '100vh',
                },
              },
            }}
          >
            <AppBar sx={{ position: 'sticky' }}>
              <Toolbar>
                <Typography sx={{ flex: 1 }} variant="h6">
                  {t('jsonEditor.fullscreenTitle', {
                    title,
                    defaultValue: `${title} (Fullscreen)`,
                  })}
                </Typography>
                <IconButton edge="end" color="inherit" onClick={exitDialog}>
                  <FullscreenExitIcon />
                </IconButton>
              </Toolbar>
            </AppBar>
            <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>{editor}</Box>
            {dialogOpen && footerNode}
          </Dialog>
        </>
      ) : (
        <>
          {editor}
          {footerNode}
        </>
      )}
    </Box>
  );
}
