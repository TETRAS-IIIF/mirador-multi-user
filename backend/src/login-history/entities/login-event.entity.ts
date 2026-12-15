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

export enum LoginMethod {
  PASSWORD = 'password',
  OIDC = 'oidc',
}

/** One successful login, shown to its user (settings, Security tab). */
@Entity('login_event')
export class LoginEvent {
  @PrimaryGeneratedColumn()
  id!: number;

  @Index()
  @Column()
  userId!: number;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: User;

  @CreateDateColumn({ type: 'datetime' })
  createdAt!: Date;

  @Column({ type: 'enum', enum: LoginMethod })
  method!: LoginMethod;

  /** The client's network (see truncateIp), never the full address. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  network!: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  userAgent!: string | null;
}
