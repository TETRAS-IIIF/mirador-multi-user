import { ForbiddenException } from '@nestjs/common';
import { ITEM_RIGHTS_PRIORITY, User_UserGroupRights } from '../enum/rights';

/** What LinkUserGroupService offers to read a user's rights on a group. */
export interface GroupRightLookup<L extends { rights: User_UserGroupRights }> {
  getHighestRightForGroup(
    groupId: number,
    userId: number,
  ): Promise<L | undefined | null>;
}

/**
 * Throws 403 unless the user is a member of the group with at least
 * `minRight` (reader by default). A personal group counts: its owner is
 * linked to it as admin. Returns the user's link to the group.
 */
export async function assertGroupRight<
  L extends { rights: User_UserGroupRights },
>(
  links: GroupRightLookup<L>,
  userId: number,
  groupId: number,
  minRight: User_UserGroupRights = User_UserGroupRights.READER,
): Promise<L> {
  const id = Number(groupId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ForbiddenException('A valid group id is required');
  }
  const link = await links.getHighestRightForGroup(id, userId);
  if (
    !link ||
    (ITEM_RIGHTS_PRIORITY[link.rights] ?? 0) < ITEM_RIGHTS_PRIORITY[minRight]
  ) {
    throw new ForbiddenException(
      'You do not have the required rights on this group',
    );
  }
  return link;
}
