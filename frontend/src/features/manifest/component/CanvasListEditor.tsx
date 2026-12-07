import {
  Dispatch,
  DragEvent,
  ReactElement,
  SetStateAction,
  useCallback,
  useEffect,
  useState,
} from 'react';
import {
  Box,
  Button,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ManifestCreationFormCanvas } from './ManifestCreationFormCanvas';
import type { IIIFCanvases, MediaField } from './ManifestCreationForm';
import {
  addLayer,
  canvasIndexById,
  makeDefaultLayer,
  moveCanvas,
  moveLayer,
  newCanvas,
  removeLayer,
  setCanvasLabel,
  setMedia,
  withCanvasIds,
} from '../utils/canvasLayers.ts';
import { detectMedia } from '../utils/detectMedia.ts';
import {
  canvasFromMedia,
  canvasMediaOf,
  type DraggedMedia,
  isMediaDrag,
  labelFromFileName,
  readDraggedMedia,
} from '../utils/mediaToCanvas.ts';

export type CanvasListT = {
  (key: string): string;
  (key: string, options?: Record<string, number | string>): string;
};

export interface CanvasListEditorProps {
  /** The canvases, in manifest order. Canvases without an id get one. */
  canvases: IIIFCanvases[];
  setCanvases: Dispatch<SetStateAction<IIIFCanvases[]>>;
  t: CanvasListT;
  /** Shows "Add a canvas" (an empty canvas, filled with a URL). Default true. */
  allowAdd?: boolean;
}

/** A canvas media from a dropped media: typed by the panel, or detected. */
const mediaFromDrop = async (
  dropped: DraggedMedia,
  title: string,
): Promise<MediaField> =>
  dropped.type
    ? canvasMediaOf(dropped, title)
    : detectMedia({ title, value: '', type: undefined }, dropped.url);

interface SortableCanvasProps {
  id: string;
  index: number;
  t: CanvasListT;
  children: (handle: ReactElement) => ReactElement;
}

const SortableCanvas = ({ id, index, t, children }: SortableCanvasProps) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  const handle = (
    <Tooltip title={t('manifestWizard.dragHelp')}>
      <IconButton
        ref={setActivatorNodeRef}
        size="small"
        sx={{ cursor: isDragging ? 'grabbing' : 'grab', touchAction: 'none' }}
        {...attributes}
        {...listeners}
        aria-label={t('manifestWizard.dragCanvas', { index: index + 1 })}
        aria-roledescription={t('manifestWizard.sortable')}
      >
        <DragIndicatorIcon />
      </IconButton>
    </Tooltip>
  );
  return (
    <Box
      ref={setNodeRef}
      sx={{
        transform: CSS.Transform.toString(transform),
        transition,
        position: 'relative',
        zIndex: isDragging ? 2 : 'auto',
        opacity: isDragging ? 0.85 : 1,
      }}
    >
      {children(handle)}
    </Box>
  );
};

/**
 * The canvases of a manifest as a list to edit: one card per canvas, with a
 * drag handle and "Move up" / "Move down" buttons (Alt+Up / Alt+Down) to
 * reorder, an editable label, the media (URL, layers) and "Remove". A media
 * dragged from the Media panel (or a link) can be dropped on a canvas to
 * replace its media, or below the list to add a canvas.
 *
 * Image sizes and video durations are not read here: the parent runs
 * `useMediaSizes` on the same canvases.
 */
export const CanvasListEditor = ({
  canvases,
  setCanvases,
  t,
  allowAdd = true,
}: CanvasListEditorProps) => {
  const [announcement, setAnnouncement] = useState('');
  const [dropping, setDropping] = useState(false);

  // Canvases from outside (assistant proposals...) get their stable id.
  useEffect(() => {
    if (canvases.some((canvas) => !canvas.id))
      setCanvases((prev) => withCanvasIds(prev));
  }, [canvases, setCanvases]);

  /** Runs `update` on the canvas with this id, wherever it is now. */
  const updateById = useCallback(
    (
      id: string,
      update: (prev: IIIFCanvases[], index: number) => IIIFCanvases[],
    ) =>
      setCanvases((prev) => {
        const index = canvasIndexById(prev, id);
        return index < 0 ? prev : update(prev, index);
      }),
    [setCanvases],
  );

  const move = (id: string, to: number) => {
    updateById(id, (prev, from) => moveCanvas(prev, from, to));
    setAnnouncement(
      t('manifestWizard.canvasMoved', { index: Math.max(0, to) + 1 }),
    );
  };

  const remove = (id: string) =>
    setCanvases((prev) => prev.filter((canvas) => canvas.id !== id));

  const handleMediaURLChange = async (
    id: string,
    mediaIndex: number,
    mediaURL: string,
  ) => {
    const current = canvases.find((c) => c.id === id)?.media[mediaIndex];
    if (!current) return;
    // Show the new URL at once, then the detected type when known.
    updateById(id, (prev, index) =>
      setMedia(prev, index, mediaIndex, { ...current, value: mediaURL }),
    );
    const detected = await detectMedia(current, mediaURL);
    updateById(id, (prev, index) =>
      // Ignore a late answer for a URL the user has changed since.
      prev[index].media[mediaIndex]?.value === mediaURL
        ? setMedia(prev, index, mediaIndex, detected)
        : prev,
    );
  };

  /** A media dropped on a canvas replaces its default media. */
  const dropOnCanvas = async (id: string, dropped: DraggedMedia) => {
    const media = await mediaFromDrop(dropped, `media-${id}`);
    updateById(id, (prev, index) =>
      prev.map((canvas, i) =>
        i === index
          ? {
              ...canvas,
              sourceMediaId: dropped.id,
              label: canvas.label || labelFromFileName(dropped.title),
              media: [
                { ...media, label: canvas.media[0]?.label },
                ...canvas.media.slice(1),
              ],
            }
          : canvas,
      ),
    );
  };

  /** A media dropped below the list becomes a new canvas. */
  const dropBelow = async (event: DragEvent) => {
    setDropping(false);
    const dropped = readDraggedMedia(event.dataTransfer);
    if (!dropped) return;
    event.preventDefault();
    const canvas = canvasFromMedia(dropped);
    if (!dropped.type) {
      canvas.media = [await mediaFromDrop(dropped, canvas.media[0].title)];
    }
    setCanvases((prev) => [...prev, canvas]);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setCanvases((prev) =>
      moveCanvas(
        prev,
        canvasIndexById(prev, String(active.id)),
        canvasIndexById(prev, String(over.id)),
      ),
    );
  };

  const position = (id: string | number) =>
    canvasIndexById(canvases, String(id)) + 1;

  const ids = canvases.map((canvas, index) => canvas.id ?? `pending-${index}`);

  return (
    <Stack spacing={2} data-testid="canvas-list-editor">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        accessibility={{
          screenReaderInstructions: {
            draggable: t('manifestWizard.dragInstructions'),
          },
          announcements: {
            onDragStart: ({ active }) =>
              t('manifestWizard.dragStart', { index: position(active.id) }),
            onDragOver: ({ over }) =>
              over
                ? t('manifestWizard.dragOver', { index: position(over.id) })
                : '',
            onDragEnd: ({ over }) =>
              over
                ? t('manifestWizard.canvasMoved', { index: position(over.id) })
                : t('manifestWizard.dragCancel'),
            onDragCancel: () => t('manifestWizard.dragCancel'),
          },
        }}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {canvases.map((canvas, canvasIndex) => {
            const id = ids[canvasIndex];
            return (
              <SortableCanvas key={id} id={id} index={canvasIndex} t={t}>
                {(handle) => (
                  <ManifestCreationFormCanvas
                    canvas={canvas}
                    canvasIndex={canvasIndex}
                    canvasCount={canvases.length}
                    t={t}
                    dragHandle={handle}
                    onMove={(to) => move(id, to)}
                    onDropMedia={(media) => void dropOnCanvas(id, media)}
                    setMedia={(media, mediaIndex) =>
                      updateById(id, (prev, index) =>
                        setMedia(prev, index, mediaIndex, media),
                      )
                    }
                    handleMediaURLChange={(mediaIndex, url) =>
                      handleMediaURLChange(id, mediaIndex, url)
                    }
                    handleRemoveCanvas={() => remove(id)}
                    onLabelChange={(label) =>
                      updateById(id, (prev, index) =>
                        setCanvasLabel(prev, index, label),
                      )
                    }
                    onAddLayer={() =>
                      updateById(id, (prev, index) => addLayer(prev, index))
                    }
                    onRemoveLayer={(mediaIndex) =>
                      updateById(id, (prev, index) =>
                        removeLayer(prev, index, mediaIndex),
                      )
                    }
                    onMoveLayer={(from, to) =>
                      updateById(id, (prev, index) =>
                        moveLayer(prev, index, from, to),
                      )
                    }
                    onMakeDefault={(mediaIndex) =>
                      updateById(id, (prev, index) =>
                        makeDefaultLayer(prev, index, mediaIndex),
                      )
                    }
                  />
                )}
              </SortableCanvas>
            );
          })}
        </SortableContext>
      </DndContext>
      <Box
        data-testid="canvas-list-drop-zone"
        onDragOver={(event) => {
          if (!isMediaDrag(event.dataTransfer)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(event) => void dropBelow(event)}
        sx={{
          p: 1.5,
          border: '2px dashed',
          borderColor: dropping ? 'primary.main' : 'divider',
          borderRadius: 1,
        }}
      >
        <Stack
          direction="row"
          spacing={2}
          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
        >
          {allowAdd && (
            <Button
              variant="outlined"
              startIcon={<AddIcon />}
              onClick={() => setCanvases((prev) => newCanvas(prev))}
            >
              {t('addNewCanvas')}
            </Button>
          )}
          <Typography variant="body2" color="text.secondary">
            {t('manifestWizard.dropOnCanvasHint')}
          </Typography>
        </Stack>
      </Box>
      <Box
        aria-live="polite"
        role="status"
        data-testid="canvas-list-status"
        sx={{
          position: 'absolute',
          width: 1,
          height: 1,
          overflow: 'hidden',
          clip: 'rect(0 0 0 0)',
        }}
      >
        {announcement}
      </Box>
    </Stack>
  );
};
