import { Box, MenuItem, Pagination, Select, Typography } from '@mui/material';
import { ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { LIST_PAGE_SIZES } from '../../utils/listView.ts';

interface PaginationControlsProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  /** Items that match, all pages together: hides the bar when there are none. */
  total?: number;
  pageSize?: number;
  /** Shows a "rows per page" menu. */
  onPageSizeChange?: (size: number) => void;
}

export const PaginationControls = ({
  currentPage,
  totalPages,
  onPageChange,
  total,
  pageSize,
  onPageSizeChange,
}: PaginationControlsProps) => {
  const { t } = useTranslation();
  const handleChange = (_event: ChangeEvent<unknown>, value: number) => {
    onPageChange(value);
  };

  if (total === 0) return null;

  const showSize = onPageSizeChange && pageSize !== undefined;
  const from =
    total !== undefined && pageSize ? (currentPage - 1) * pageSize + 1 : 0;
  const to =
    total !== undefined && pageSize
      ? Math.min(currentPage * pageSize, total)
      : 0;

  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 2,
      }}
    >
      {showSize && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Typography variant="body2" color="text.secondary" id="rows-per-page">
            {t('list.rowsPerPage')}
          </Typography>
          <Select
            size="small"
            variant="standard"
            value={pageSize}
            labelId="rows-per-page"
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
          >
            {LIST_PAGE_SIZES.map((size) => (
              <MenuItem key={size} value={size}>
                {size}
              </MenuItem>
            ))}
          </Select>
          {total !== undefined && (
            <Typography variant="body2" color="text.secondary">
              {t('list.rangeShort', { from, to, total })}
            </Typography>
          )}
        </Box>
      )}
      {totalPages > 1 && (
        <Pagination
          count={totalPages}
          page={currentPage}
          onChange={handleChange}
          color="primary"
          showFirstButton={totalPages > 5}
          showLastButton={totalPages > 5}
        />
      )}
      {!showSize && totalPages <= 1 && (
        <Pagination
          count={totalPages}
          page={currentPage}
          onChange={handleChange}
          color="primary"
        />
      )}
    </Box>
  );
};
