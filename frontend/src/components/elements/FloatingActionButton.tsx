import { Fab } from "@mui/material";
import { ReactNode } from "react";

interface IFloatingActionButtonProps {
  content: string;
  Icon: ReactNode;
  onClick: () => void;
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
}: IFloatingActionButtonProps) => {
  return (
    <>
      <Fab variant="extended" color="primary" sx={FabStyle} onClick={onClick}>
        {Icon}
        {content}
      </Fab>
    </>
  );
};
