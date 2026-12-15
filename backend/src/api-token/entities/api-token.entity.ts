import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../BaseEntities/users/entities/user.entity';
import { ApiTokenScope } from '../api-token.constants';

/**
 * A personal access token, for scripts. Only the SHA-256 of the token is
 * stored: the token itself is shown once, when it is created.
 */
@Entity('api_token')
export class ApiToken {
  @PrimaryGeneratedColumn()
  id!: number;

  @Index()
  @Column()
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @Column({ length: 100 })
  name!: string;

  @Index({ unique: true })
  @Column({ type: 'char', length: 64, select: false })
  tokenHash!: string;

  /** The start of the token (`mmu_pat_ab12`), to recognise it. */
  @Column({ length: 16 })
  prefix!: string;

  @Column({ type: 'enum', enum: ApiTokenScope })
  scope!: ApiTokenScope;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @Column({ type: 'datetime', nullable: true })
  lastUsedAt!: Date | null;

  /** Null: never expires. */
  @Column({ type: 'datetime', nullable: true })
  expiresAt!: Date | null;
}
