import { Box, Chip, CircularProgress, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getAnnotationOriginal } from '../../mirador/api/annotationApi';
import { compareAnnotations } from '../annotationDiff';
import { Annotation } from '../types';
import { ANNOTATIONS_QUERY_KEY } from '../hooks/useAnnotationSearch';

/**
 * What a person changed in an annotation the assistant wrote: text (word
 * diff), tags added or removed, and whether the region moved.
 */
export const AnnotationChanges = ({ anno }: { anno: Annotation }) => {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: [
      ...ANNOTATIONS_QUERY_KEY,
      'original',
      anno.projectId,
      anno.id,
      anno['mmu:version'],
    ],
    queryFn: () =>
      getAnnotationOriginal(Number(anno.projectId), String(anno.id)),
    enabled: Boolean(anno.id),
  });

  if (query.isPending) return <CircularProgress size={18} />;
  if (query.isError || !query.data?.original) {
    return (
      <Typography variant="body2" color="text.secondary">
        {t('annotations.changes.unavailable')}
      </Typography>
    );
  }

  const changes = compareAnnotations(query.data.original, query.data.current);
  const nothing =
    !changes.textChanged &&
    changes.tagsAdded.length === 0 &&
    changes.tagsRemoved.length === 0 &&
    !changes.targetChanged;

  return (
    <Box data-testid="annotation-changes">
      {nothing && (
        <Typography variant="body2" color="text.secondary">
          {t('annotations.changes.none')}
        </Typography>
      )}
      {changes.textChanged && (
        <Typography
          variant="body2"
          component="p"
          sx={{ whiteSpace: 'pre-wrap', mb: 1 }}
        >
          {changes.text.map((part, i) =>
            part.kind === 'same' ? (
              <span key={i}>{part.text}</span>
            ) : (
              <Box
                key={i}
                component={part.kind === 'added' ? 'ins' : 'del'}
                sx={{
                  bgcolor:
                    part.kind === 'added' ? 'success.light' : 'error.light',
                  color:
                    part.kind === 'added'
                      ? 'success.contrastText'
                      : 'error.contrastText',
                  textDecoration:
                    part.kind === 'removed' ? 'line-through' : 'none',
                  borderRadius: 0.5,
                }}
              >
                {part.text}
              </Box>
            ),
          )}
        </Typography>
      )}
      {(changes.tagsAdded.length > 0 || changes.tagsRemoved.length > 0) && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1 }}>
          {changes.tagsAdded.map((tag) => (
            <Chip
              key={`+${tag}`}
              size="small"
              color="success"
              label={`+ ${tag}`}
            />
          ))}
          {changes.tagsRemoved.map((tag) => (
            <Chip
              key={`-${tag}`}
              size="small"
              color="error"
              variant="outlined"
              label={`− ${tag}`}
              sx={{ textDecoration: 'line-through' }}
            />
          ))}
        </Box>
      )}
      {changes.targetChanged && (
        <Typography variant="body2" color="text.secondary">
          {t('annotations.changes.region')}
        </Typography>
      )}
    </Box>
  );
};
