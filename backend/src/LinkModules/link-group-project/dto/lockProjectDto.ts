import { Allow } from 'class-validator';

export class LockProjectDto {
  @Allow()
  projectId: number;

  @Allow()
  lock: boolean;
}
