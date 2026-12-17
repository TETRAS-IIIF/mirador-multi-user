import { ReactNode } from 'react';
import { IconButton, styled } from '@mui/material';
import { useTranslation } from 'react-i18next';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';

interface DrawerHeaderProps {
  isSideDrawerExpanded: boolean;
  handleDrawerClose: () => void;
  handleDrawerOpen: () => void;
  /** The search field, left of the toggle; under it when collapsed. */
  children?: ReactNode;
}

const StyledDrawerHeader = styled('div', {
  shouldForwardProp: (prop) => prop !== 'expanded',
})<{ expanded: boolean }>(({ theme, expanded }) => ({
  display: 'flex',
  // Collapsed, the toggle comes first and the search icon under it. The
  // order changes, not the tree, so the search keeps its state.
  flexDirection: expanded ? 'row' : 'column-reverse',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: theme.spacing(0.5),
  padding: theme.spacing(expanded ? 0 : 1, 1),
  ...theme.mixins.toolbar,
}));

export function DrawerHeader({
  isSideDrawerExpanded,
  handleDrawerClose,
  handleDrawerOpen,
  children,
}: DrawerHeaderProps) {
  const { t } = useTranslation();
  return (
    <StyledDrawerHeader expanded={isSideDrawerExpanded}>
      {children}
      <IconButton
        aria-label={t(
          isSideDrawerExpanded ? 'sideMenuCollapse' : 'sideMenuExpand',
        )}
        onClick={isSideDrawerExpanded ? handleDrawerClose : handleDrawerOpen}
      >
        {!isSideDrawerExpanded ? <ChevronRightIcon /> : <ChevronLeftIcon />}
      </IconButton>
    </StyledDrawerHeader>
  );
}
