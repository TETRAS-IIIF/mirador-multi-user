import { ForbiddenException } from '@nestjs/common';
import { ITEM_RIGHTS_PRIORITY } from '../enum/rights';

type Right = 'admin' | 'editor' | 'reader';

const priority = (right?: string | null): number =>
  (right && ITEM_RIGHTS_PRIORITY[right]) || 0;

/**
 * Checks that a user holding `callerRight` on an item may share it with the
 * `requested` rights, and returns the rights to grant (reader by default).
 *
 * Sharing follows the share dialog: editors and admins can share, readers
 * cannot, and nobody can grant more than they hold (an editor grants reader
 * or editor, never admin). Throws a 403 otherwise.
 */
export function assertCanShare<R extends Right>(
  callerRight: R | null | undefined,
  requested: R | null | undefined,
  defaultRight: R,
): R {
  const toGrant = requested ?? defaultRight;
  if (priority(callerRight) < ITEM_RIGHTS_PRIORITY.editor) {
    throw new ForbiddenException(
      'You need editor or admin rights on this item to share it.',
    );
  }
  if (priority(toGrant) === 0) {
    throw new ForbiddenException('Unknown rights.');
  }
  if (priority(toGrant) > priority(callerRight)) {
    throw new ForbiddenException(
      'You cannot grant rights higher than your own.',
    );
  }
  return toGrant;
}

/**
 * Checks that a user holding `callerRight` on an item may change an existing
 * link from `currentRight` to `newRight`. The caller needs editor or admin
 * rights and cannot touch a link above their own rights (an editor cannot
 * downgrade an admin) nor raise one above them. Throws a 403 otherwise.
 */
export function assertCanChangeLink(
  callerRight: string | null | undefined,
  currentRight: string | null | undefined,
  newRight: string | null | undefined,
): void {
  if (priority(callerRight) < ITEM_RIGHTS_PRIORITY.editor) {
    throw new ForbiddenException(
      'You need editor or admin rights on this item to change its access.',
    );
  }
  if (priority(newRight) === 0) {
    throw new ForbiddenException('Unknown rights.');
  }
  if (
    priority(currentRight) > priority(callerRight) ||
    priority(newRight) > priority(callerRight)
  ) {
    throw new ForbiddenException(
      'You cannot modify a user with higher privileges.',
    );
  }
}
