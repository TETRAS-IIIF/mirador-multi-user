import IState from '../../mirador/interface/IState.ts';
import { User } from '../../auth/types/types.ts';
import { UserGroup } from '../../user-group/types/types.ts';
import { Dayjs } from 'dayjs';
import { ITEM_RIGHTS } from '../../../utils/mmu_types.ts';

export type Project = {
  created_at: Dayjs;
  description: string;
  id: number;
  lockedAt: Date;
  lockedByUserId: number;
  metadata: Record<string, string>;
  noteTemplate?: Template[];
  owner: User;
  /** Id of the user who created the project (sent by the backend). */
  ownerId: number;
  rights?: ITEM_RIGHTS;
  share?: string;
  shared: boolean;
  snapShots: Snapshot[];
  tags?: string[];
  thumbnailUrl?: string;
  title: string;
  updated_at: Dayjs;
  userWorkspace: IState;
};

export type Template = {
  id: string;
  title: string;
  content: string;
};
export type ProjectGroup = {
  personalOwnerGroupId?: number;
  id: number;
  rights: ITEM_RIGHTS;
  user_group: UserGroup;
};
export type ProjectUser = {
  id: number;
  rights: ITEM_RIGHTS;
  project: Project;
};

export type ProjectGroupUpdateDto = {
  id?: number;
  project: {
    id: number;
    title: string;
    userWorkspace: IState;
    ownerId?: number;
    noteTemplate?: Template[];
    tags?: string[];
  };
  rights?: ITEM_RIGHTS;
  group?: UserGroup;
  shared?: boolean;
};
export type CreateProjectDto = {
  title: string;
  ownerId: number;
  userWorkspace: IState | undefined;
  metadata: Record<string, string>;
};

export type LockProjectDto = {
  projectId: number;
  lock: boolean;
};

export type Snapshot = {
  id: number;
  title: string;
  hash: string;
  creator: string;
  /** As the backend sends it (`created_at` column). */
  created_at?: string | Date;
  updated_at: Date;
  project: Project;
  /** Listed in Explore by its owner. */
  listed?: boolean;
  /** Admin decision; `taken_down` means the link answers 404. */
  moderation?: SnapshotModeration;
};

export type SnapshotModeration = 'ok' | 'unlisted' | 'taken_down';
