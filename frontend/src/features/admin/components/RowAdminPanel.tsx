import React from 'react';
import { Collapse, IconButton, TableCell, TableRow } from '@mui/material';
import { KeyboardArrowDown, KeyboardArrowUp } from '@mui/icons-material';
import { AdminExpandableContent } from './AdminExpandableContent.tsx';

interface RowData {
  value: React.ReactNode;
  align?: 'right' | 'left' | 'center';
}

interface RowProps {
  id: number;
  data: RowData[];
  canValidate: boolean;
}

interface SingleRowProps {
  row: RowProps;
  setConfirmDeleteUserModal: (userId: number) => void;
  onUserChanged: () => void;
}

export function RowAdminPanel({
  row,
  setConfirmDeleteUserModal,
  onUserChanged,
}: SingleRowProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <TableRow>
        <TableCell>
          <IconButton
            aria-label="expand row"
            size="small"
            onClick={() => setOpen(!open)}
          >
            {open ? <KeyboardArrowUp /> : <KeyboardArrowDown />}
          </IconButton>
        </TableCell>
        {row.data.map((cell, index) => (
          <TableCell
            key={index}
            align={cell.align || 'left'}
            sx={{ whiteSpace: 'nowrap' }}
          >
            {cell.value}
          </TableCell>
        ))}
      </TableRow>
      <TableRow>
        {/* No padding nor border while closed: no empty band between rows. */}
        <TableCell
          colSpan={row.data.length + 2}
          sx={{ paddingY: 0, borderBottom: open ? undefined : 'none' }}
        >
          <Collapse in={open} timeout="auto" unmountOnExit>
            <AdminExpandableContent
              id={row.id}
              canValidate={row.canValidate}
              setConfirmDeleteUserModal={setConfirmDeleteUserModal}
              onUserChanged={onUserChanged}
            />
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
}
