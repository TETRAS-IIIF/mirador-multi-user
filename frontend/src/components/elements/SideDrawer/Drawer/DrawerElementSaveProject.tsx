import { Divider, List, ListItem, Tooltip } from '@mui/material';
import { ItemButton } from '../../SideBar/ItemButton';
import WorkIcon from '@mui/icons-material/Work';
import SaveIcon from '@mui/icons-material/Save';
import { useTranslation } from 'react-i18next';
import { SaveStatusIndicator } from './SaveStatusIndicator.tsx';
import { SaveStatusDisplay } from '../../../../features/projects/hooks/useProjectSaveStatus.ts';

interface DrawerElementSaveProjectProps {
  open: boolean;
  projectSelected: any;
  saveProject: () => void;
  saveStatus: SaveStatusDisplay;
  lastSavedAt: number | null;
}

export function DrawerElementSaveProject({
  open,
  projectSelected,
  saveProject,
  saveStatus,
  lastSavedAt,
}: DrawerElementSaveProjectProps) {
  const { t } = useTranslation();

  return (
    <List sx={{ padding: 0, margin: 0 }}>
      <Tooltip title={projectSelected!.title} placement="left">
        <ListItem sx={{ padding: 0, margin: 0 }}>
          <ItemButton
            icon={<WorkIcon />}
            text={projectSelected!.title}
            open={open}
            selected={false}
            action={() => console.log('')}
          />
        </ListItem>
      </Tooltip>
      <Divider />
      {saveStatus !== 'readOnly' && (
        <Tooltip title={t('save')} placement="left">
          <ListItem sx={{ padding: 0 }}>
            <ItemButton
              open={open}
              selected={false}
              icon={<SaveIcon />}
              text={t('saveProject')}
              action={saveProject}
              assistantTarget="project.save"
            />
          </ListItem>
        </Tooltip>
      )}
      <SaveStatusIndicator
        status={saveStatus}
        lastSavedAt={lastSavedAt}
        onRetry={saveProject}
        open={open}
      />
    </List>
  );
}
