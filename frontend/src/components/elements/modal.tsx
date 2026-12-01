import Modal from '@mui/material/Modal';
import { Box, DialogTitle, IconButton } from '@mui/material';
import { ReactNode } from 'react';
import CloseIcon from '@mui/icons-material/Close';

interface IOpenModalProps {
  openModal: boolean | number;
  setOpenModal: (open: boolean) => void;
  children: ReactNode;
  width: number;
  /**
   * Where the modal opens (default: the whole window). The page column keeps
   * the assistant dock usable beside it.
   */
  container?: () => HTMLElement | null;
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

export const MMUModal = ({
  openModal,
  setOpenModal,
  children,
  width,
  container,
}: IOpenModalProps) => {
  return (
    <Modal
      open={openModal as boolean}
      onClose={() => setOpenModal(false)}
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
      <Box sx={{ ...style, width: width, maxWidth: 'calc(100% - 32px)' }}>
        <DialogTitle id="id" sx={{ padding: 0 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
            }}
          >
            <Box>
              <IconButton
                onClick={() => setOpenModal(false)}
                sx={{ padding: 0 }}
              >
                <CloseIcon />
              </IconButton>
            </Box>
          </Box>
        </DialogTitle>
        {children}
      </Box>
    </Modal>
  );
};
