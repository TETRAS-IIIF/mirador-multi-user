import { describe, expect, it, vi } from 'vitest';

vi.mock('../user-group/api/getAllUserGroups.ts', () => ({
  getAllUserGroups: vi.fn(async () => [
    { id: 10, title: 'me', type: 'personal' },
    { id: 20, title: 'Seminar 2027', type: 'multi-user' },
    { id: 30, title: 'Texcoco', type: 'multi-user' },
  ]),
}));
vi.mock('../user-group/api/getAllGroupUsers.ts', () => ({
  GetAllGroupUsers: vi.fn(async (groupId: number) => {
    if (groupId === 30) throw new Error('403');
    return [
      { user: { id: 3, name: 'me', mail: 'me@example.org' } },
      { user: { id: 4, name: 'bob', mail: 'bob@example.org' } },
      { user: null },
    ];
  }),
}));

import { GetAllGroupUsers } from '../user-group/api/getAllGroupUsers.ts';
import { loadVisiblePeople, visiblePeople } from './mentionPeople.ts';

describe('people of the @ picker', () => {
  it('are the members of the user groups, once each, without the user', () => {
    const { groups, people } = visiblePeople(
      3,
      [
        { id: 20, title: 'Seminar 2027' },
        { id: 30, title: 'Texcoco' },
      ],
      [
        [{ user: { id: 3, name: 'me' } }, { user: { id: 4, name: 'bob' } }],
        [{ user: { id: 4, name: 'bob' } }, { user: { id: 5, name: 'eve' } }],
      ],
    );
    expect(people).toEqual([
      { id: 4, name: 'bob', groups: ['Seminar 2027', 'Texcoco'] },
      { id: 5, name: 'eve', groups: ['Texcoco'] },
    ]);
    expect(groups.map((g) => g.members.map((m) => m.name))).toEqual([
      ['me', 'bob'],
      ['bob', 'eve'],
    ]);
  });

  it('reads shared groups only, keeps no email, and survives a refused list', async () => {
    const { groups, people } = await loadVisiblePeople(3);
    expect(GetAllGroupUsers).toHaveBeenCalledTimes(2);
    expect(GetAllGroupUsers).not.toHaveBeenCalledWith(10);
    expect(groups.map((g) => [g.id, g.members.length])).toEqual([
      [20, 2],
      [30, 0],
    ]);
    expect(people).toEqual([{ id: 4, name: 'bob', groups: ['Seminar 2027'] }]);
    expect(JSON.stringify({ groups, people })).not.toContain('@');
  });
});
