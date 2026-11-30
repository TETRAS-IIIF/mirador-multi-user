import {
  Box,
  Chip,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getReviewStats } from '../../mirador/api/annotationApi';
import { ANNOTATIONS_QUERY_KEY } from '../hooks/useAnnotationSearch';
import { acceptanceRate, topReasons } from '../reviewStats';

/** How each model's drafts fared: kept, edited, rejected and why. */
export const ReviewStatsTable = () => {
  const { t } = useTranslation();
  const stats = useQuery({
    queryKey: [...ANNOTATIONS_QUERY_KEY, 'review-stats'],
    queryFn: getReviewStats,
  });
  if (!Array.isArray(stats.data) || stats.data.length === 0) return null;

  return (
    <Paper sx={{ p: 1.5, mb: 2 }} data-testid="review-stats">
      <Typography variant="subtitle1" gutterBottom>
        {t('annotations.stats.title')}
      </Typography>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>{t('annotations.stats.model')}</TableCell>
            <TableCell align="right">
              {t('annotations.stats.accepted')}
            </TableCell>
            <TableCell align="right">{t('annotations.stats.edited')}</TableCell>
            <TableCell align="right">
              {t('annotations.stats.rejected')}
            </TableCell>
            <TableCell align="right">
              {t('annotations.stats.waiting')}
            </TableCell>
            <TableCell align="right">{t('annotations.stats.rate')}</TableCell>
            <TableCell>{t('annotations.stats.reasons')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {stats.data.map((s) => {
            const rate = acceptanceRate(s);
            return (
              <TableRow key={s.model ?? ''}>
                <TableCell>
                  {s.model ?? t('annotations.unknownModel')}
                </TableCell>
                <TableCell align="right">{s.accepted}</TableCell>
                <TableCell align="right">{s.edited}</TableCell>
                <TableCell align="right">{s.rejected}</TableCell>
                <TableCell align="right">{s.waiting}</TableCell>
                <TableCell align="right">
                  {rate === null ? '–' : `${Math.round(rate * 100)} %`}
                </TableCell>
                <TableCell>
                  <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                    {topReasons(s).map(([reason, n]) => (
                      <Chip
                        key={reason}
                        size="small"
                        variant="outlined"
                        label={`${t(`annotations.reject.reasons.${reason}`)} · ${n}`}
                      />
                    ))}
                  </Box>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </Paper>
  );
};
