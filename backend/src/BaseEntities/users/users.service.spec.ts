import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UsersService } from './users.service';
import { User } from './entities/user.entity';
import { EmailServerService } from '../../utils/email/email.service';
import * as bcrypt from 'bcrypt';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { TokenVersionService } from '../../token-version/token-version.service';
import { Project } from '../project/entities/project.entity';
import { Manifest } from '../manifest/entities/manifest.entity';
import { Media } from '../media/entities/media.entity';

describe('UsersService', () => {
  let service: UsersService;
  let repo: jest.Mocked<Repository<User>>;
  let email: { sendConfirmationEmail: jest.Mock };
  let tokenVersions: { revoke: jest.Mock; forget: jest.Mock };

  beforeEach(async () => {
    tokenVersions = { revoke: jest.fn(), forget: jest.fn() };
    const repoMock: Partial<jest.Mocked<Repository<User>>> = {
      findOne: jest.fn(),
      findOneBy: jest.fn(),
      find: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };
    // Queries that select the secret columns resolve to what findOne is
    // mocked to return.
    const queryBuilder = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      getOne: jest.fn(() => repoMock.findOne({})),
    };
    repoMock.createQueryBuilder = jest.fn(() => queryBuilder) as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(User),
          useValue: repoMock,
        },
        {
          provide: EmailServerService,
          useValue: { sendConfirmationEmail: jest.fn() },
        },
        { provide: TokenVersionService, useValue: tokenVersions },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
    repo = module.get(getRepositoryToken(User));
    email = module.get(EmailServerService);
  });

  it('recordLogin sets the login date and increments the count in SQL', async () => {
    await service.recordLogin(4);
    const [id, fields] = (repo.update as jest.Mock).mock.calls[0];
    expect(id).toBe(4);
    expect(fields.lastConnectedAt).toBeInstanceOf(Date);
    expect(fields.loginCounter()).toBe('loginCounter + 1');
  });

  it('findOne calls repository with id', async () => {
    const user = { id: 1, mail: 'a@b.c' } as User;
    repo.findOne.mockResolvedValue(user);

    const result = await service.findOne(1);

    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 1 } });
    expect(result).toBe(user);
  });

  it('findAdminUser only matches an admin account', async () => {
    const admin = { id: 1, _isAdmin: true } as User;
    repo.findOne.mockResolvedValue(admin);

    await expect(service.findAdminUser(1)).resolves.toBe(admin);

    expect(repo.findOne).toHaveBeenCalledWith({
      where: { id: 1, _isAdmin: true },
    });
  });

  describe('token revocation', () => {
    beforeEach(() => {
      repo.findOne.mockResolvedValue({
        id: 1,
        mail: 'a@b.c',
        password: 'hash',
      } as User);
      repo.update.mockResolvedValue({ affected: 1 } as any);
    });

    it('revokes the tokens when the password is set (reset)', async () => {
      await service.updateUser(1, { password: 'new-hash' } as any);
      expect(tokenVersions.revoke).toHaveBeenCalledWith(1);
    });

    it('revokes the tokens when the email changes', async () => {
      repo.findOne.mockResolvedValue({
        id: 1,
        mail: 'a@b.c',
        password: await bcrypt.hash('old-password', 4),
      } as User);
      await service.updateProfile(1, {
        mail: 'new@b.c',
        oldPassword: 'old-password',
      });
      expect(tokenVersions.revoke).toHaveBeenCalledWith(1);
    });

    it('keeps the tokens for an unchanged email or other fields', async () => {
      await service.updateProfile(1, { mail: 'a@b.c', name: 'A' });
      await service.updateUser(1, { lastConnectedAt: new Date() });
      expect(tokenVersions.revoke).not.toHaveBeenCalled();
    });

    it('drops the cached state of a deleted user', async () => {
      repo.delete.mockResolvedValue({ affected: 1 } as any);
      await service.deleteUser(1);
      expect(tokenVersions.forget).toHaveBeenCalledWith(1);
    });
  });

  describe('updateProfile', () => {
    const OLD = 'old-password';
    let user: User;
    const smtp = process.env.SMTP_DOMAIN;

    beforeEach(async () => {
      user = {
        id: 1,
        name: 'alice',
        mail: 'alice@example.org',
        password: await bcrypt.hash(OLD, 4),
        preferredLanguage: 'en',
      } as User;
      repo.findOne.mockResolvedValue(user);
      repo.update.mockResolvedValue({ affected: 1 } as any);
      process.env.SMTP_DOMAIN = 'smtp.example.org';
    });

    afterEach(() => {
      if (smtp === undefined) delete process.env.SMTP_DOMAIN;
      else process.env.SMTP_DOMAIN = smtp;
    });

    it('refuses a wrong old password even when confirm differs', async () => {
      await expect(
        service.updateProfile(1, {
          oldPassword: 'wrong',
          newPassword: 'new-password',
          confirmPassword: 'other-password',
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('refuses a confirm that differs from the new password', async () => {
      await expect(
        service.updateProfile(1, {
          oldPassword: OLD,
          newPassword: 'new-password',
          confirmPassword: 'other-password',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('hashes the new password', async () => {
      await service.updateProfile(1, {
        oldPassword: OLD,
        newPassword: 'new-password',
        confirmPassword: 'new-password',
      });
      const changes = repo.update.mock.calls[0][1] as Partial<User>;
      expect(Object.keys(changes)).toEqual(['password']);
      expect(await bcrypt.compare('new-password', changes.password)).toBe(true);
      expect(tokenVersions.revoke).toHaveBeenCalledWith(1);
    });

    it('copies only name, mail and password', async () => {
      await service.updateProfile(1, {
        name: 'bob',
        isEmailConfirmed: true,
        _isAdmin: true,
        loginCounter: 9,
      } as any);
      expect(repo.update).toHaveBeenCalledWith(1, { name: 'bob' });
    });

    it('lets a user without local password change their name', async () => {
      repo.findOne.mockResolvedValue({ ...user, password: '' } as User);
      await service.updateProfile(1, {
        name: 'bob',
        mail: user.mail,
        oldPassword: '',
        newPassword: '',
        confirmPassword: '',
      });
      expect(repo.update).toHaveBeenCalledWith(1, { name: 'bob' });
    });

    it('refuses a mail or password change without local password', async () => {
      repo.findOne.mockResolvedValue({ ...user, password: '' } as User);
      await expect(
        service.updateProfile(1, { mail: 'new@example.org' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.updateProfile(1, {
          oldPassword: '',
          newPassword: 'new-password',
          confirmPassword: 'new-password',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('refuses a mail change without the right current password', async () => {
      for (const oldPassword of [undefined, '', 'wrong']) {
        await expect(
          service.updateProfile(1, { mail: 'new@example.org', oldPassword }),
        ).rejects.toBeInstanceOf(UnauthorizedException);
      }
      expect(repo.update).not.toHaveBeenCalled();
      expect(email.sendConfirmationEmail).not.toHaveBeenCalled();
    });

    it('unconfirms a new mail and sends a confirmation link', async () => {
      const result = await service.updateProfile(1, {
        mail: 'new@example.org',
        oldPassword: OLD,
      });
      expect(repo.update).toHaveBeenCalledWith(1, {
        mail: 'new@example.org',
        isEmailConfirmed: false,
      });
      expect(email.sendConfirmationEmail).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'new@example.org' }),
      );
      expect(result).toEqual({ updated: true, mailConfirmationRequired: true });
      expect(tokenVersions.revoke).toHaveBeenCalledWith(1);
    });

    it('keeps the account confirmed when no SMTP is configured', async () => {
      delete process.env.SMTP_DOMAIN;
      const result = await service.updateProfile(1, {
        mail: 'new@example.org',
        oldPassword: OLD,
      });
      expect(repo.update).toHaveBeenCalledWith(1, {
        mail: 'new@example.org',
        isEmailConfirmed: true,
      });
      expect(email.sendConfirmationEmail).not.toHaveBeenCalled();
      expect(result.mailConfirmationRequired).toBe(false);
    });
  });

  describe('findAllUsersWithContentCounts', () => {
    it('adds owned project, manifest and media counts to each user', async () => {
      const users = [
        Object.assign(new User(), { id: 1, mail: 'a@b.c' }),
        Object.assign(new User(), { id: 2, mail: 'd@e.f' }),
      ];
      repo.find.mockResolvedValue(users);
      // MariaDB returns COUNT(*) as a string.
      const rowsByEntity = new Map<unknown, unknown[]>([
        [Project, [{ userId: 1, count: '3' }]],
        [
          Manifest,
          [
            { userId: 1, count: '2' },
            { userId: 2, count: '5' },
          ],
        ],
        [Media, [{ userId: '2', count: 7 }]],
      ]);
      const groupBy = jest.fn().mockReturnThis();
      (repo as any).manager = {
        createQueryBuilder: jest.fn((entity) => ({
          select: jest.fn().mockReturnThis(),
          addSelect: jest.fn().mockReturnThis(),
          groupBy,
          getRawMany: jest.fn(async () => rowsByEntity.get(entity)),
        })),
      };

      const result = await service.findAllUsersWithContentCounts();

      expect(groupBy).toHaveBeenCalledWith('e.ownerId');
      expect(groupBy).toHaveBeenCalledWith('e.idCreator');
      expect(
        result.map(({ id, projectCount, manifestCount, mediaCount }) => ({
          id,
          projectCount,
          manifestCount,
          mediaCount,
        })),
      ).toEqual([
        { id: 1, projectCount: 3, manifestCount: 2, mediaCount: 0 },
        { id: 2, projectCount: 0, manifestCount: 5, mediaCount: 7 },
      ]);
      // Serialization still drops secrets and keeps the counts.
      const json = JSON.parse(JSON.stringify(result[0]));
      expect(json.projectCount).toBe(3);
      expect(json.password).toBeUndefined();
    });
  });
});
