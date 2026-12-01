import { Fab } from "@mui/material";
import { ReactNode } from "react";

interface IFloatingActionButtonProps {
  content: string;
  Icon: ReactNode;
  onClick: () => void;
  /** Name the assistant uses to point at this button ("show me"). */
  assistantControl?: string;
}

const FabStyle = {
  margin: 0,
  top: "auto",
  // Clear of the assistant dock on the right edge, when there is one.
  right: "calc(30px + var(--mmu-dock-width, 0px))",
  bottom: 30,
  left: "auto",
  position: "fixed",
};

export const FloatingActionButton = ({
  content,
  Icon,
  onClick,
  assistantControl,
}: IFloatingActionButtonProps) => {
  return (
    <>
      <Fab
        variant="extended"
        color="primary"
        sx={FabStyle}
        onClick={onClick}
        data-assistant-control={assistantControl}
      >
        {Icon}
        {content}
      </Fab>
    </>
  );
};
