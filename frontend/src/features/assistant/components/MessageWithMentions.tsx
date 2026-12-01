/* eslint-disable @typescript-eslint/no-explicit-any -- Mirador's Redux state is untyped. */
import { Chip, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { type MessagePart, splitMentions } from '../mentions.ts';
import { runViewerAction, showAnnotation } from '../viewerBridge.ts';
import { MentionIcon } from './MentionIcon.tsx';

/** Finds an annotation loaded in the viewer, to show it on its canvas. */
function loadedAnnotation(viewer: any, id: string) {
  const annotations = viewer?.store?.getState()?.annotations ?? {};
  for (const [canvasId, pages] of Object.entries<any>(annotations)) {
    for (const page of Object.values<any>(pages ?? {})) {
      const found = (page?.json?.items ?? []).find((a: any) => a?.id === id);
      if (found) return { id, canvasId, target: found.target };
    }
  }
  return null;
}

/** A message the user sent, with its @ mentions as chips. */
export function MessageWithMentions({
  text,
  viewer,
}: {
  text: string;
  viewer?: any;
}) {
  const { t } = useTranslation();
  const open = (part: Extract<MessagePart, { type: 'mention' }>) => {
    if (part.kind === 'canvas') {
      runViewerAction(viewer, 'open_canvas', { canvas_id: part.id });
    } else if (part.kind === 'annotation') {
      const annotation = loadedAnnotation(viewer, part.id);
      if (annotation) showAnnotation(viewer, annotation);
    }
  };
  return (
    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
      {splitMentions(text).map((part, index) =>
        part.type === 'text' ? (
          part.text
        ) : (
          <Chip
            key={index}
            size="small"
            variant="outlined"
            component="span"
            icon={<MentionIcon kind={part.kind} />}
            label={part.label}
            title={t(`assistant.mentionKind.${part.kind}`)}
            data-testid="assistant-message-mention"
            sx={{ mx: 0.25, verticalAlign: 'middle', maxWidth: 220 }}
            {...(viewer &&
            (part.kind === 'canvas' || part.kind === 'annotation')
              ? { onClick: () => open(part) }
              : {})}
          />
        ),
      )}
    </Typography>
  );
}
