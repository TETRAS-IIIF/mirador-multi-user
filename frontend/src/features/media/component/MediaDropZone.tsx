import { Box, Typography } from '@mui/material';
import { DragEvent, ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import {
  collectDroppedFiles,
  isFileDrag,
} from '../utils/collectDroppedFiles.ts';

interface MediaDropZoneProps {
  children: ReactNode;
  onFilesDropped: (files: File[]) => void;
}

/**
 * Accepts files and folders dragged from the computer. Shows an overlay while
 * files are dragged over it. Other drags (text, links) are ignored.
 */
export const MediaDropZone = ({
  children,
  onFilesDropped,
}: MediaDropZoneProps) => {
  const { t } = useTranslation();
  const [isDragging, setIsDragging] = useState(false);
  // dragenter/dragleave fire for every child element: count them.
  const depth = useRef(0);

  const handleDragEnter = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    depth.current++;
    setIsDragging(true);
  };

  const handleDragOver = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer)) return;
    depth.current = Math.max(0, depth.current - 1);
    if (depth.current === 0) setIsDragging(false);
  };

  const handleDrop = (event: DragEvent) => {
    if (!isFileDrag(event.dataTransfer)) return;
    event.preventDefault();
    depth.current = 0;
    setIsDragging(false);
    void collectDroppedFiles(event.dataTransfer).then(onFilesDropped);
  };

  return (
    <Box
      data-testid="media-drop-zone"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      sx={{ position: 'relative', minHeight: '100%' }}
    >
      {children}
      {isDragging && (
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            zIndex: 1100,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1,
            border: '3px dashed',
            borderColor: 'primary.main',
            borderRadius: 1,
            backgroundColor: 'rgba(255, 255, 255, 0.85)',
            pointerEvents: 'none',
          }}
        >
          <UploadFileIcon color="primary" fontSize="large" />
          <Typography variant="h6" color="primary">
            {t('dropFilesToUpload')}
          </Typography>
        </Box>
      )}
    </Box>
  );
};
