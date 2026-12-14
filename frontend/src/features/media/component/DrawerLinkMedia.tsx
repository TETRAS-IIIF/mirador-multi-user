import { useSideBarDrawerProps } from '../../../components/elements/RightSideBar/useSideBarInset.ts';
import {
  AppBar,
  Button,
  Drawer,
  Grid,
  Paper,
  TextField,
  Toolbar,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMoreSharp';
import { ChangeEvent, FormEvent, useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface IDrawerCreateMediaProps {
  modalCreateMediaIsOpen: boolean;
  toggleModalMediaCreation: () => void;
  CreateMediaWithLink: (link: string) => Promise<void>;
  isPending: boolean;
}

export const DrawerLinkMedia = ({
  modalCreateMediaIsOpen,
  toggleModalMediaCreation,
  CreateMediaWithLink,
  isPending,
}: IDrawerCreateMediaProps) => {
  const [mediaLink, setMediaLink] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const { t } = useTranslation();
  const sideBarDrawerProps = useSideBarDrawerProps();

  const handleNameChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setMediaLink(event.target.value);
    },
    [],
  );

  const handleLinkingMedia = useCallback(
    async (event?: FormEvent) => {
      if (event) event.preventDefault();
      try {
        await CreateMediaWithLink(mediaLink);
      } catch {
        // The caller told the user; the link stays in the field to retry.
        return;
      }
      toggleModalMediaCreation();
      setMediaLink('');
    },
    [CreateMediaWithLink, mediaLink, toggleModalMediaCreation],
  );

  const handleToggleModalGroupCreation = useCallback(() => {
    toggleModalMediaCreation();
    setMediaLink('');
  }, [toggleModalMediaCreation]);

  const handleDrawerTransition = () => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };
  return (
    <>
      <div>
        <Drawer
          {...sideBarDrawerProps}
          sx={{ zIndex: 9999 }}
          anchor="bottom"
          open={modalCreateMediaIsOpen}
          onClose={handleToggleModalGroupCreation}
          ModalProps={{
            onAnimationEnd: handleDrawerTransition,
          }}
        >
          <Paper
            sx={{
              left: '0',
              marginTop: 6,
              paddingBottom: 2,
              paddingLeft: { sm: 3, xs: 2 },
              paddingRight: { sm: 3, xs: 2 },
              paddingTop: 2,
              right: '0',
              zIndex: 9999,
            }}
          >
            <AppBar position="absolute" color="primary" enableColorOnDark>
              <Toolbar variant="dense">
                <Button color="inherit" onClick={toggleModalMediaCreation}>
                  <ExpandMoreIcon />
                </Button>
                <Typography>{t('linkMedia')}</Typography>
              </Toolbar>
            </AppBar>
            <form onSubmit={handleLinkingMedia}>
              <Grid container sx={{ alignItems: 'center' }} spacing={2}>
                <Grid>
                  <label>{t('mediaLink')}:</label>
                </Grid>
                <Grid sx={{ width: '70%' }}>
                  <TextField
                    slotProps={{
                      htmlInput: {
                        maxLength: 255,
                      },
                    }}
                    inputRef={inputRef}
                    onChange={handleNameChange}
                    sx={{ width: '100%' }}
                    placeholder={t('validURLToMedia')}
                  ></TextField>
                </Grid>
                <Grid>
                  <Button
                    size="large"
                    variant="contained"
                    onClick={handleLinkingMedia}
                    loading={isPending}
                  >
                    {t('add')}
                  </Button>
                </Grid>
              </Grid>
            </form>
          </Paper>
        </Drawer>
      </div>
    </>
  );
};
