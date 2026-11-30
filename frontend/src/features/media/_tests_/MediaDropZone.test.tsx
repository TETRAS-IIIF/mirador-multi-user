import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MediaDropZone } from '../component/MediaDropZone.tsx';

const fileDrag = (files: File[]) => ({
  dataTransfer: {
    types: ['Files'],
    files,
    items: files.map((file) => ({
      kind: 'file',
      webkitGetAsEntry: () => ({
        isFile: true,
        isDirectory: false,
        name: file.name,
        file: (ok: (f: File) => void) => ok(file),
      }),
    })),
    dropEffect: 'none',
  },
});

describe('MediaDropZone', () => {
  it('shows an overlay while files are dragged and passes dropped files', async () => {
    const onFilesDropped = vi.fn();
    render(
      <MediaDropZone onFilesDropped={onFilesDropped}>
        <p>media list</p>
      </MediaDropZone>,
    );
    const zone = screen.getByTestId('media-drop-zone');
    const files = [new File(['x'], 'a.png'), new File(['y'], 'b.png')];

    fireEvent.dragEnter(zone, fileDrag(files));
    expect(screen.getByText('dropFilesToUpload')).toBeTruthy();

    fireEvent.drop(zone, fileDrag(files));
    expect(screen.queryByText('dropFilesToUpload')).toBeNull();
    await waitFor(() => expect(onFilesDropped).toHaveBeenCalledWith(files));
  });

  it('ignores drags that carry no files', () => {
    const onFilesDropped = vi.fn();
    render(
      <MediaDropZone onFilesDropped={onFilesDropped}>
        <p>media list</p>
      </MediaDropZone>,
    );
    const zone = screen.getByTestId('media-drop-zone');
    const textDrag = { dataTransfer: { types: ['text/plain'] } };

    fireEvent.dragEnter(zone, textDrag);
    fireEvent.drop(zone, textDrag);

    expect(screen.queryByText('dropFilesToUpload')).toBeNull();
    expect(onFilesDropped).not.toHaveBeenCalled();
  });
});
