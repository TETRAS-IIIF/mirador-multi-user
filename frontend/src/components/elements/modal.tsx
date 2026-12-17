import Modal from '@mui/material/Modal';
import {
  Box,
  DialogTitle,
  IconButton,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { ReactNode, useState } from 'react';
import CloseIcon from '@mui/icons-material/Close';
import {
  UnsavedChangesContext,
  useDiscardConfirm,
} from '../../utils/customHooks/useUnsavedChangesGuard.tsx';

interface IOpenModalProps {
  openModal: boolean | number;
  setOpenModal: (open: boolean) => void;
  children: ReactNode;
  width: number;
  /**
   * Where the modal opens (default: the whole window). The page column keeps
   * the assistant dock usable beside it.
   * Decide it before the modal opens and keep it while open: MUI aria-hides
   * everything else in the container when it opens, and a modal moved
   * afterwards would land inside a hidden node, out of screen readers' reach.
   */
  container?: () => HTMLElement | null;
  /**
   * The content holds unsaved changes: Escape, a backdrop click or the close
   * button ask before closing. Content can also report it itself with
   * `useUnsavedChangesGuard`.
   */
  isDirty?: boolean;
  /**
   * Below the `sm` breakpoint the modal fills the whole screen instead of
   * floating in the middle. Opt-in: other modals keep their size.
   */
  fullScreenOnMobile?: boolean;
}

const style = {
  position: 'absolute',
  top: '50%',
  left: '50%',
  transform: 'translate(-50%, -50%)',
  bgcolor: 'background.paper',
  boxShadow: 24,
  pt: 2,
  px: 4,
  pb: 3,
  zIndex: 1300,
};

const fullScreenStyle = {
  ...style,
  top: 0,
  left: 0,
  transform: 'none',
  width: '100%',
  maxWidth: '100%',
  height: '100dvh',
  overflowY: 'auto',
  boxShadow: 'none',
  px: 2,
  pb: 2,
};

export const MMUModal = ({
  openModal,
  setOpenModal,
  children,
  width,
  container,
  isDirty = false,
  fullScreenOnMobile = false,
}: IOpenModalProps) => {
  const theme = useTheme();
  const isPhone = useMediaQuery(theme.breakpoints.down('sm'));
  const fullScreen = fullScreenOnMobile && isPhone;
  const [contentIsDirty, setContentIsDirty] = useState(false);
  const { requestClose, confirmDialog } = useDiscardConfirm(
    isDirty || contentIsDirty,
  );
  const close = () => requestClose(() => setOpenModal(false));

  return (
    <Modal
      open={openModal as boolean}
      onClose={close}
      container={container}
      disableEnforceFocus
      aria-labelledby="child-modal-title"
      aria-describedby="child-modal-description"
      slotProps={{
        backdrop: {
          sx: { zIndex: 800 },
        },
      }}
      sx={{ zIndex: 1300, overflow: 'scroll' }}
    >
      <Box
        data-fullscreen={fullScreen || undefined}
        sx={
          fullScreen
            ? fullScreenStyle
            : { ...style, width: width, maxWidth: 'calc(100% - 32px)' }
        }
      >
        <DialogTitle id="id" sx={{ padding: 0 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
            }}
          >
            <Box>
              <IconButton onClick={close} sx={{ padding: 0 }}>
                <CloseIcon />
              </IconButton>
            </Box>
          </Box>
        </DialogTitle>
        <UnsavedChangesContext.Provider value={setContentIsDirty}>
          {children}
        </UnsavedChangesContext.Provider>
        {confirmDialog}
      </Box>
    </Modal>
  );
};
