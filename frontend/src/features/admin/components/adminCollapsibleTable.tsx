import {
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
} from '@mui/material';
import { ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAdminPanel } from './RowAdminPanel.tsx';
import { ModalConfirmDelete } from '../../projects/components/ModalConfirmDelete.tsx';
import { MMUModal } from '../../../components/elements/modal.tsx';
import { deleteAccount } from '../../auth/api/deleteAccount.ts';
import toast from 'react-hot-toast';

interface RowData {
  value: ReactNode;
  align?: 'right' | 'left' | 'center';
}

interface RowProps {
  id: number;
  data: RowData[];
  /** The account's mail or terms of use still need validating. */
  canValidate: boolean;
}

export interface Column<SortKey extends string = string> {
  label: string;
  align?: 'right' | 'left' | 'center';
  sortKey?: SortKey;
}

interface CollapsibleTableProps<SortKey extends string> {
  columns: Column<SortKey>[];
  rows: RowProps[];
  sortKey: SortKey;
  sortDirection: 'asc' | 'desc';
  /** A click on a column header: the parent sorts (server side). */
  onSort: (key: SortKey) => void;
  /** Reloads the list after a change (validation, deletion). */
  onUserChanged: () => void;
}

/** The users table. Sorting and paging are done by the parent. */
export function AdminCollapsibleTable<SortKey extends string>({
  columns,
  rows,
  sortKey,
  sortDirection,
  onSort,
  onUserChanged,
}: CollapsibleTableProps<SortKey>) {
  const [confirmDeleteUserModal, setConfirmDeleteUserModal] = useState<
    number | undefined
  >(undefined);
  const { t } = useTranslation();

  const handleDeleteAccount = async () => {
    if (confirmDeleteUserModal) {
      const responseDelete = await deleteAccount(confirmDeleteUserModal);
      if (responseDelete) {
        toast.success(t('confirm_delete_account'));
      }
      setConfirmDeleteUserModal(undefined);
      onUserChanged();
    }
  };

  return (
    <>
      <TableContainer component={Paper}>
        {/* Wider than the page: scrolls sideways inside its own box. */}
        <Table size="small" aria-label={t('users')}>
          <TableHead>
            <TableRow>
              <TableCell />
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
              <RowAdminPanel
                key={row.id}
                row={row}
                setConfirmDeleteUserModal={setConfirmDeleteUserModal}
                onUserChanged={onUserChanged}
              />
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {confirmDeleteUserModal != undefined && (
        <MMUModal
          width={400}
          openModal={confirmDeleteUserModal}
          setOpenModal={() => setConfirmDeleteUserModal(undefined)}
        >
          <ModalConfirmDelete
            deleteItem={handleDeleteAccount}
            content={t('admin_delete_Confirmation')}
            buttonLabel={t('deleteDefinitely')}
            itemId={confirmDeleteUserModal}
          />
        </MMUModal>
      )}
    </>
  );
}
