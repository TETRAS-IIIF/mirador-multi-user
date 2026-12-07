import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast, { Toaster } from 'react-hot-toast';
import { TaggingForm } from './taggingForm';
import { tagging } from '../api/tagging.ts';
import { removeTag } from '../api/RemoveTag.ts';
import { getTagsForObject } from '../api/getTagsForObject.ts';
import { HttpError } from '../../../utils/errorMessage.ts';
import { OBJECT_TYPES } from '../../../utils/mmu_types.ts';

vi.mock('react-i18next', async () => ({
  ...(await vi.importActual<typeof import('react-i18next')>('react-i18next')),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../api/tagging.ts', () => ({ tagging: vi.fn() }));
vi.mock('../api/RemoveTag.ts', () => ({ removeTag: vi.fn() }));
vi.mock('../api/getTagsForObject.ts', () => ({ getTagsForObject: vi.fn() }));
vi.mock('../api/lookingForTags.ts', () => ({
  lookingForTags: vi.fn().mockResolvedValue([]),
}));

const renderForm = async () => {
  render(
    <>
      <Toaster />
      <TaggingForm object={{ id: 5 }} objectTypes={OBJECT_TYPES.PROJECT} />
    </>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Tagging' }));
};

describe('TaggingForm errors', () => {
  beforeEach(() => {
    vi.mocked(tagging).mockReset();
    vi.mocked(removeTag).mockReset();
    vi.mocked(getTagsForObject).mockReset().mockResolvedValue([
      { tagId: 1, tag: { id: 1, title: 'maps' } },
    ]);
  });
  afterEach(() => {
    act(() => toast.remove());
  });

  it('says the tag was not added and keeps it in the field', async () => {
    vi.mocked(tagging).mockRejectedValue(new HttpError(403));
    await renderForm();
    const field = screen.getByRole('combobox');
    await userEvent.type(field, 'history');
    await userEvent.click(screen.getByRole('button', { name: 'ADD' }));

    expect(await screen.findByText('tagAddFailed')).toBeInTheDocument();
    expect(
      screen.getByText('requestError.forbidden requestError.inputKept'),
    ).toBeInTheDocument();
    expect(tagging).toHaveBeenCalledWith('history', 5);
    expect(field).toHaveValue('history');
  });

  it('says the tag was not removed, and Retry removes it again', async () => {
    vi.mocked(removeTag)
      .mockRejectedValueOnce(new HttpError(500))
      .mockResolvedValueOnce(undefined);
    await renderForm();
    const chip = await screen.findByText('maps');
    const deleteIcon = chip
      .closest('.MuiChip-root')!
      .querySelector('.MuiChip-deleteIcon')!;
    await userEvent.click(deleteIcon);

    expect(await screen.findByText('tagRemoveFailed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(removeTag).toHaveBeenCalledTimes(2));
  });
});
