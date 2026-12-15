import { beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { renderWithProviders } from '../../test/test-utils';
import { SnapshotFactory } from './SnapshotFactory';
import { generateSnapshot } from '../../features/projects/api/snapshot/generateProjectSnapShot.ts';
import { updateSnapshot } from '../../features/projects/api/snapshot/updateSnapshot.ts';
import { HttpError } from '../../utils/errorMessage.ts';
import { toastError } from '../../utils/toastError.tsx';

vi.mock('react-hot-toast', () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  });
  return { default: toast };
});
vi.mock('react-i18next', async () => ({
  ...(await vi.importActual<typeof import('react-i18next')>('react-i18next')),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../../utils/toastError.tsx', () => ({ toastError: vi.fn() }));
vi.mock(
  '../../features/projects/api/snapshot/generateProjectSnapShot.ts',
  () => ({ generateSnapshot: vi.fn() }),
);
vi.mock('../../features/projects/api/snapshot/deleteSnapshot.ts', () => ({
  deleteSnapshot: vi.fn(),
}));
vi.mock('../../features/projects/api/snapshot/updateSnapshot.ts', () => ({
  updateSnapshot: vi.fn(),
}));

type Handlers = {
  handleCreateSnapshot: () => Promise<void>;
  updateSnapshot: (title: string, projectId: number, id: number) => Promise<void>;
};
let handlers: Handlers;
vi.mock('./shareLink.tsx', () => ({
  ShareLink: (props: Handlers) => {
    handlers = props;
    return null;
  },
}));

const renderFactory = () => {
  const fetchItems = vi.fn();
  renderWithProviders(
    <SnapshotFactory item={{ id: 7, snapshots: [] }} fetchItems={fetchItems} />,
  );
  return fetchItems;
};

describe('SnapshotFactory errors', () => {
  beforeEach(() => {
    vi.mocked(generateSnapshot).mockReset();
    vi.mocked(updateSnapshot).mockReset();
    vi.mocked(toastError).mockClear();
    vi.mocked(toast.error).mockClear();
  });

  it('says why a snapshot was not created, and Retry creates it again', async () => {
    const error = new HttpError(500);
    vi.mocked(generateSnapshot).mockRejectedValue(error);
    renderFactory();
    await handlers.handleCreateSnapshot();

    expect(toastError).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ what: 'snapshotCreateFailed', error }),
    );
    const { retry } = vi.mocked(toastError).mock.calls[0][1];
    vi.mocked(generateSnapshot).mockResolvedValue({ id: 1 });
    await retry!();
    expect(generateSnapshot).toHaveBeenCalledTimes(2);
  });

  it('keeps the "open the project first" message for a project without workspace', async () => {
    vi.mocked(generateSnapshot).mockRejectedValue(new HttpError(400));
    renderFactory();
    await handlers.handleCreateSnapshot();
    expect(toast.error).toHaveBeenCalledWith('Error_generate_snapshot');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('says the snapshot is too large, without a Retry that would fail again', async () => {
    vi.mocked(generateSnapshot).mockRejectedValue(new HttpError(413));
    renderFactory();
    await handlers.handleCreateSnapshot();
    expect(toast.error).toHaveBeenCalledWith('snapshotPublic_tooLarge');
    expect(toastError).not.toHaveBeenCalled();
  });

  it('keeps the new title when the rename fails', async () => {
    vi.mocked(updateSnapshot).mockRejectedValue(new HttpError(403));
    const fetchItems = renderFactory();
    await handlers.updateSnapshot('Before the edit', 7, 3);

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        expect.any(Function),
        expect.objectContaining({
          what: 'snapshotRenameFailed',
          inputKept: true,
        }),
      ),
    );
    // Reloading the list would put the old title back in the field.
    expect(fetchItems).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });
});
