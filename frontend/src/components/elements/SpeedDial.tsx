import * as React from 'react';
import { ReactNode } from 'react';
import Box from '@mui/material/Box';
import SpeedDial from '@mui/material/SpeedDial';
import SpeedDialIcon from '@mui/material/SpeedDialIcon';
import SpeedDialAction from '@mui/material/SpeedDialAction';
import { Backdrop } from '@mui/material';

type Action = {
  icon: ReactNode;
  name: string;
  onClick: () => void;
};

interface ISpeedDialTooltipOpen {
  actions: Action[];
  /** Name the assistant uses to point at this menu ("show me"). */
  assistantControl?: string;
}

export default function SpeedDialTooltipOpen({
  actions,
  assistantControl,
}: ISpeedDialTooltipOpen) {
  const [open, setOpen] = React.useState(false);

  const handleToggle = () => setOpen((prevOpen) => !prevOpen);

  return (
    <Box sx={{ height: 330, transform: 'translateZ(0px)', flexGrow: 1 }}>
      <Backdrop open={open} />
      <SpeedDial
        ariaLabel="SpeedDial tooltip"
        data-assistant-control={assistantControl}
        sx={{
          position: 'absolute',
          bottom: 16,
          right: 16,
        }}
        icon={<SpeedDialIcon />}
        onClick={handleToggle}
        open={open}
        direction={'left'}
      >
        {actions.map((action) => (
          <SpeedDialAction
            key={action.name}
            icon={action.icon}
            onClick={action.onClick}
            slotProps={{ tooltip: { title: action.name, placement: 'top' } }}
          />
        ))}
      </SpeedDial>
    </Box>
  );
}
