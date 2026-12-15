import {
  Chip,
  Link,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
} from '@mui/material';
import { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { adminUserPath } from '../../../routes/appPaths.ts';

export interface Column<SortKey extends string = string> {
  label: string;
  align?: 'right' | 'left' | 'center';
  sortKey?: SortKey;
}

export interface AdminUserRow {
  id: number;
  mail: string;
  suspended: boolean;
  /** One cell per column, after the mail column. */
  cells: { value: ReactNode; align?: 'right' | 'left' | 'center' }[];
}

interface AdminUsersTableProps<SortKey extends string> {
  /** The first column is the mail, a link to the user's page. */
  columns: Column<SortKey>[];
  rows: AdminUserRow[];
  sortKey: SortKey;
  sortDirection: 'asc' | 'desc';
  /** A click on a column header: the parent sorts (server side). */
  onSort: (key: SortKey) => void;
}

/**
 * The users table. Sorting and paging are done by the parent; a row opens
 * the user's page.
 */
export function AdminUsersTable<SortKey extends string>({
  columns,
  rows,
  sortKey,
  sortDirection,
  onSort,
}: AdminUsersTableProps<SortKey>) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // The list's query, so the user's page can come back to the same view.
  const listState = { listSearch: useLocation().search };

  return (
    // Wider than the page: scrolls sideways inside its own box.
    <TableContainer component={Paper}>
      <Table size="small" aria-label={t('users')}>
        <TableHead>
          <TableRow>
            {columns.map((column) => {
              const isActive = sortKey === column.sortKey;
              return (
                <TableCell
                  key={column.sortKey || column.label}
                  align={column.align || 'left'}
                  sortDirection={isActive ? sortDirection : false}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  {column.sortKey ? (
                    <TableSortLabel
                      active={isActive}
                      direction={isActive ? sortDirection : 'asc'}
                      onClick={() => onSort(column.sortKey as SortKey)}
                    >
                      {column.label}
                    </TableSortLabel>
                  ) : (
                    column.label
                  )}
                </TableCell>
              );
            })}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.id}
              hover
              sx={{ cursor: 'pointer' }}
              onClick={() =>
                navigate(adminUserPath(row.id), { state: listState })
              }
            >
              <TableCell sx={{ whiteSpace: 'nowrap' }}>
                {/* The link for keyboards and screen readers; the row for mice. */}
                <Link
                  component={RouterLink}
                  to={adminUserPath(row.id)}
                  state={listState}
                  onClick={(event) => event.stopPropagation()}
                >
                  {row.mail}
                </Link>
                {row.suspended && (
                  <Chip
                    size="small"
                    color="warning"
                    label={t('admin_user_suspended')}
                    sx={{ marginLeft: 1 }}
                  />
                )}
              </TableCell>
              {row.cells.map((cell, index) => (
                <TableCell
                  key={index}
                  align={cell.align || 'left'}
                  sx={{ whiteSpace: 'nowrap' }}
                >
                  {cell.value}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
