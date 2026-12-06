import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import MMUCard from './MMUCard';
import { ITEM_RIGHTS, OBJECT_TYPES } from '../../utils/mmu_types';

/** A card as a reader sees it: the button removes it from their list. */
const renderReaderCard = (objectTypes: OBJECT_TYPES) => {
  const onRemove = vi.fn();
  renderWithProviders(
    <MMUCard
      id={5}
      rights={ITEM_RIGHTS.READER}
      description=""
      HandleOpenModal={() => undefined}
      openModal={false}
      itemLabel="Seminar 2027"
      item={{ id: 5, title: 'Seminar 2027', share: undefined } as never}
      objectTypes={objectTypes}
      ownerId={1}
      handleRemoveFromList={onRemove}
    />,
  );
  return onRemove;
};

describe('the reader\'s "remove from list" button', () => {
  it.each([
    [OBJECT_TYPES.PROJECT, 'Remove project from list'],
    [OBJECT_TYPES.MANIFEST, 'Remove manifest from list'],
    [OBJECT_TYPES.MEDIA, 'Remove media from list'],
  ])(
    'names the %s, and its confirmation removes it from the list',
    (type, tooltip) => {
      const onRemove = renderReaderCard(type);
      fireEvent.click(screen.getByLabelText(tooltip));
      const dialog = screen.getByRole('presentation', { hidden: true });
      expect(dialog.textContent).toContain(
        'Are you sure you want to remove Seminar 2027 from your list',
      );
      fireEvent.click(
        within(dialog).getByRole('button', { name: 'Remove from my list' }),
      );
      expect(onRemove).toHaveBeenCalledWith(5);
    },
  );

  it('on a group, says it leaves the group', () => {
    const onRemove = renderReaderCard(OBJECT_TYPES.GROUP);
    fireEvent.click(screen.getByLabelText('Leave the group'));
    const dialog = screen.getByRole('presentation', { hidden: true });
    expect(dialog.textContent).toContain(
      'Are you sure you want to leave the group Seminar 2027?',
    );
    expect(dialog.textContent).not.toContain('from your list');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Leave the group' }),
    );
    expect(onRemove).toHaveBeenCalledWith(5);
  });
});
