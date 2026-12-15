import {
  Column,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { LinkUserGroup } from '../../../LinkModules/link-user-group/entities/link-user-group.entity';
import { Impersonation } from '../../../impersonation/entities/impersonation.entity';
import { Language } from '../../../utils/email/utils';

@Entity()
export class User {
  @PrimaryGeneratedColumn()
  id!: number;

  @Index({ unique: true })
  @Column({ length: 300 })
  mail!: string;

  @Index({ unique: true })
  @Column({ length: 300 })
  name: string;

  // Secret columns are never loaded unless asked for explicitly (see
  // UsersService.findOneByMailWithSecrets), so no route can return them.
  @Index()
  @Column({ type: 'text', nullable: true, select: false })
  resetToken: string;

  @Index()
  @Column({ length: 300, select: false })
  password: string;

  @Index()
  @Column({ type: 'timestamp', default: () => 'current_timestamp' })
  createdAt!: Date;

  @Index()
  @Column({ type: 'boolean', default: false })
  _isAdmin: boolean;

  @Column({ default: false })
  isEmailConfirmed: boolean;

  @OneToMany(() => LinkUserGroup, (linkUserGroup) => linkUserGroup.user, {
    cascade: true,
    onDelete: 'CASCADE',
  })
  linkUserGroups: LinkUserGroup[];

  @OneToMany(() => Impersonation, (impersonation) => impersonation.user)
  impersonations: Impersonation[];

  @Index()
  @Column({ nullable: true, type: 'enum', enum: Language })
  preferredLanguage: Language;

  @Index()
  @Column({ nullable: true })
  lastConnectedAt: Date | null;

  @Column({ type: 'int', default: 0 })
  loginCounter: number;

  @Column({ nullable: true })
  termsValidatedAt: Date;

  /**
   * Set by an admin: the account can't log in and its tokens are refused,
   * its data is kept. Null for an active account.
   */
  @Column({ type: 'datetime', nullable: true })
  suspendedAt: Date | null;

  /** Raised to revoke every login token issued so far (`tv` claim). */
  @Column({ type: 'int', default: 0 })
  tokenVersion: number;

  /** Daily mail when a linked manifest or media of the user breaks. */
  @Column({ type: 'boolean', default: true })
  linkCheckMails: boolean;

  /** Never serialize secrets, even when a caller loaded them. */
  toJSON() {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { password, resetToken, ...rest } = this;
    return rest;
  }
}
