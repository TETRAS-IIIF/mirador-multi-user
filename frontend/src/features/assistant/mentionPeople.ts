import { getAllUserGroups } from '../user-group/api/getAllUserGroups.ts';
import { GetAllGroupUsers } from '../user-group/api/getAllGroupUsers.ts';
import { USER_GROUP_TYPES } from '../../utils/mmu_types.ts';
import type { GroupLike, PersonLike } from './mentionCandidates.ts';

/** Member lists read at most for this many groups (one request each). */
export const MAX_GROUPS_READ = 50;

type GroupRow = {
  id: number;
  title: string;
  type?: string;
  thumbnailUrl?: string;
};
type MemberRow = { user?: { id?: number; name?: string } | null };

/**
 * The groups and people of the @ picker: the user's shared groups and the
 * members of those groups, as the Groups page shows them. Their personal
 * group, the user themselves and emails are left out.
 */
export function visiblePeople(
  userId: number,
  groups: GroupRow[],
  members: MemberRow[][],
): { groups: GroupLike[]; people: PersonLike[] } {
  const people = new Map<number, PersonLike>();
  const shared = groups.map((group, i): GroupLike => {
    const list = (members[i] ?? []).flatMap((row) =>
      typeof row?.user?.id === 'number'
        ? [{ id: row.user.id, name: String(row.user.name ?? '') }]
        : [],
    );
    for (const member of list) {
      if (member.id === userId) continue;
      const person = people.get(member.id) ?? { ...member, groups: [] };
      person.groups.push(group.title);
      people.set(member.id, person);
    }
    return {
      id: group.id,
      title: group.title,
      thumbnailUrl: group.thumbnailUrl,
      members: list,
    };
  });
  return { groups: shared, people: [...people.values()] };
}

/** Reads the user's shared groups and their members (with the user's JWT). */
export async function loadVisiblePeople(userId: number) {
  const all = await getAllUserGroups(userId).catch(() => []);
  const groups: GroupRow[] = (Array.isArray(all) ? all : [])
    .filter((g: GroupRow) => g?.type !== USER_GROUP_TYPES.PERSONAL)
    .slice(0, MAX_GROUPS_READ);
  const members = await Promise.all(
    groups.map((g) =>
      GetAllGroupUsers(g.id).then(
        (rows: unknown) => (Array.isArray(rows) ? (rows as MemberRow[]) : []),
        () => [],
      ),
    ),
  );
  return visiblePeople(userId, groups, members);
}
