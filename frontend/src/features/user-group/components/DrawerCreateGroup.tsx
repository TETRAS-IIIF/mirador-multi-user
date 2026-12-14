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
import {
  ChangeEvent,
  KeyboardEvent,
  useCallback,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';

interface IDrawerCreateGroupProps {
  modalCreateGroup: boolean;
  toggleModalGroupCreation: () => void;
  handleCreatGroup: (title: string) => void;
}

export const DrawerCreateGroup = ({
  modalCreateGroup,
  toggleModalGroupCreation,
  handleCreatGroup,
}: IDrawerCreateGroupProps) => {
  const [userGroupName, setUserGroupName] = useState<string>('');
  const { t } = useTranslation();
  const sideBarDrawerProps = useSideBarDrawerProps();
  const inputRef = useRef<HTMLInputElement>(null);

  const handleNameChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setUserGroupName(event.target.value);
    },
    [],
  );

  const handleUserCreation = useCallback(() => {
    if (userGroupName.trim()) {
      toggleModalGroupCreation();
      handleCreatGroup(userGroupName);
      setUserGroupName('');
    }
  }, [handleCreatGroup, userGroupName, toggleModalGroupCreation]);

  const handleToggleModalGroupCreation = useCallback(() => {
    toggleModalGroupCreation();
    setUserGroupName('');
  }, [toggleModalGroupCreation]);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && userGroupName.trim()) {
      event.preventDefault();
      handleUserCreation();
    }
  };

  const handleDrawerTransition = () => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };

  return (
    <div>
      <Drawer
        {...sideBarDrawerProps}
        anchor="bottom"
        open={modalCreateGroup}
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
            paddingTop: 2,
            right: '0',
          }}
        >
          <AppBar position="absolute" color="primary" enableColorOnDark>
            <Toolbar variant="dense">
              <Button color="inherit" onClick={toggleModalGroupCreation}>
                <ExpandMoreIcon />
              </Button>
              <Typography>{t('createGroup')}</Typography>
            </Toolbar>
          </AppBar>
          <Grid>
            <Grid container sx={{ alignItems: 'center' }} spacing={2}>
              <Grid>
                <Typography>{t('groupTitleLabel')}</Typography>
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
                  onKeyDown={handleKeyDown}
                  sx={{ width: '100%' }}
                />
              </Grid>
              <Grid>
                <Button
                  size="large"
                  variant="contained"
                  onClick={handleUserCreation}
                  disabled={userGroupName.length < 1}
                >
                  {t('createGroupMAJ')}
                </Button>
              </Grid>
            </Grid>
          </Grid>
        </Paper>
      </Drawer>
    </div>
  );
};
