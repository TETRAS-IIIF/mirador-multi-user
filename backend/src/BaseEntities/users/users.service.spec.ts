import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UsersService } from './users.service';
import { User } from './entities/user.entity';
import { BadRequestException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';

describe('UsersService', () => {
  let service: UsersService;
  let repo: jest.Mocked<Repository<User>>;

  beforeEach(async () => {
    const repoMock: Partial<jest.Mocked<Repository<User>>> = {
      findOne: jest.fn(),
      findOneBy: jest.fn(),
      find: jest.fn(),
      save: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(User),
          useValue: repoMock,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
    repo = module.get(getRepositoryToken(User));
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // Optional: example of a simple behavior test
  it('findOne calls repository with id', async () => {
    const user = { id: 1, mail: 'a@b.c' } as User;
    repo.findOne.mockResolvedValue(user);

    const result = await service.findOne(1);

    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 1 } });
    expect(result).toBe(user);
  });

  describe('updateUser: new password policy', () => {
    const mail = 'owner@example.org';

    beforeEach(async () => {
      repo.findOne.mockResolvedValue({
        id: 1,
        mail,
        password: await bcrypt.hash('the old password', 4),
      } as User);
    });

    it.each([
      ['too short', 'short-pass'],
      ['over 72 bytes', 'x'.repeat(73)],
      ['equal to the email', mail],
    ])('refuses a new password %s with 400', async (_case, newPassword) => {
      await expect(
        service.updateUser(1, {
          oldPassword: 'the old password',
          newPassword,
          confirmPassword: newPassword,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('refuses a new password equal to the new email', async () => {
      await expect(
        service.updateUser(1, {
          mail: 'new.address@example.org',
          oldPassword: 'the old password',
          newPassword: 'new.address@example.org',
          confirmPassword: 'new.address@example.org',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('accepts a valid new password and stores its hash', async () => {
      await service.updateUser(1, {
        oldPassword: 'the old password',
        newPassword: 'a brand new password',
        confirmPassword: 'a brand new password',
      });
      const [, dto] = repo.update.mock.calls[0] as [number, Partial<User>];
      expect(await bcrypt.compare('a brand new password', dto.password)).toBe(
        true,
      );
    });

    it('does not check the policy when the password is not changed', async () => {
      await service.updateUser(1, { name: 'renamed' });
      expect(repo.update).toHaveBeenCalledWith(1, { name: 'renamed' });
    });
  });

  describe('create', () => {
    it('no longer checks the length of the (already hashed) password', async () => {
      repo.save.mockImplementation(async (u) => u as User);
      await expect(
        service.create({
          mail: 'a@b.c',
          name: 'a',
          password: '$2b$10$hash',
        } as any),
      ).resolves.toBeDefined();
    });
  });
});
