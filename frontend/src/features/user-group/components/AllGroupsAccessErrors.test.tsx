import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast, { Toaster } from 'react-hot-toast';
import { AllGroups } from './AllGroups';
import { grantAccessToGroup } from '../api/grantAccessToGroup.ts';
import { ChangeAccessToGroup } from '../api/ChangeAccessToGroup.ts';
import { deleteGroup } from '../api/deleteGroup.ts';
import { HttpError } from '../../../utils/errorMessage.ts';
import { Selector } from '../../../components/Selector.tsx';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';
import { User } from '../../auth/types/types.ts';
import { UserGroup } from '../types/types.ts';

vi.mock('react-i18next', async () => ({
  ...(await vi.importActual<typeof import('react-i18next')>('react-i18next')),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../api/grantAccessToGroup.ts', () => ({ grantAccessToGroup: vi.fn() }));
vi.mock('../api/ChangeAccessToGroup.ts', () => ({
  ChangeAccessToGroup: vi.fn(),
}));
vi.mock('../api/deleteGroup.ts', () => ({ deleteGroup: vi.fn() }));

// The card is replaced by its props: the test calls the handlers directly.
type CardProps = {
  deleteItem: (itemId: number) => Promise<void>;
  setItemToAdd: (value: unknown) => void;
  setItemList: (value: unknown) => void;
  AddAccessListItemFunction: (itemId: number) => Promise<void>;
  handleSelectorChange: (
    item: { id: number; title: string },
    value: string,
    itemId: number,
  ) => Promise<void | boolean>;
};
let card: CardProps;
vi.mock('../../../components/elements/MMUCard.tsx', () => ({
  default: (props: CardProps) => {
    card = props;
    return null;
  },
}));

const user = { id: 1, name: 'Owner' } as User;
const group = { id: 9, title: 'Team', ownerId: 1 } as UserGroup;
const member = { user: { id: 2, name: 'Ana' }, rights: ITEM_RIGHTS.READER };

const fetchGroups = vi.fn();
const renderGroups = () =>
  render(
    <>
      <Toaster />
      <AllGroups user={user} fetchGroups={fetchGroups} groups={[group]} />
    </>,
  );

describe('AllGroups access errors', () => {
  beforeEach(() => {
    vi.mocked(grantAccessToGroup).mockReset();
    vi.mocked(ChangeAccessToGroup).mockReset();
    vi.mocked(deleteGroup).mockReset();
  });
  afterEach(() => {
    act(() => toast.remove());
  });

  it('says the member was not added and that the selection is kept', async () => {
    vi.mocked(grantAccessToGroup).mockRejectedValue(new HttpError(500));
    renderGroups();
    act(() => card.setItemToAdd(member));
    await act(() => card.AddAccessListItemFunction(group.id));

    expect(await screen.findByText('accessAddFailed')).toBeInTheDocument();
    expect(
      screen.getByText('requestError.server requestError.inputKept'),
    ).toBeInTheDocument();
    expect(grantAccessToGroup).toHaveBeenCalledWith(member.user, group);
  });

  it('tells a refused rights change and asks the selector to go back', async () => {
    vi.mocked(ChangeAccessToGroup).mockRejectedValue(new HttpError(403));
    renderGroups();
    act(() => card.setItemList([member]));
    let result: void | boolean = undefined;
    await act(async () => {
      result = await card.handleSelectorChange(
        { id: 2, title: 'Ana' },
        ITEM_RIGHTS.ADMIN,
        group.id,
      );
    });

    expect(result).toBe(false);
    expect(
      await screen.findByText('not_allowed_to_modify_rights'),
    ).toBeInTheDocument();
    expect(screen.getByText('requestError.forbidden')).toBeInTheDocument();
  });
});

describe('AllGroups delete errors', () => {
  afterEach(() => {
    act(() => toast.remove());
  });

  it('says the group was not deleted and does not reload the list', async () => {
    vi.mocked(deleteGroup).mockRejectedValue(new HttpError(403));
    renderGroups();
    fetchGroups.mockClear();
    await act(() => card.deleteItem(group.id));

    expect(await screen.findByText('groupDeleteFailed')).toBeInTheDocument();
    expect(screen.getByText('requestError.forbidden')).toBeInTheDocument();
    expect(fetchGroups).not.toHaveBeenCalled();
  });
});

describe('Selector', () => {
  it('goes back to the previous rights when the change is refused', async () => {
    const onChange = vi.fn().mockResolvedValue(false);
    render(
      <Selector
        value={ITEM_RIGHTS.READER}
        rights={Object.values(ITEM_RIGHTS)}
        onChange={onChange}
      />,
    );
    await userEvent.click(screen.getByRole('combobox'));
    await userEvent.click(
      await screen.findByRole('option', { name: ITEM_RIGHTS.EDITOR }),
    );
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole('combobox')).toHaveTextContent(ITEM_RIGHTS.READER),
    );
  });
});
