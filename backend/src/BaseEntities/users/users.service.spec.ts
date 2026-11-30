import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UsersService } from './users.service';
import { User } from './entities/user.entity';
import { TokenVersionService } from '../../token-version/token-version.service';

describe('UsersService', () => {
  let service: UsersService;
  let repo: jest.Mocked<Repository<User>>;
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

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getRepositoryToken(User),
          useValue: repoMock,
        },
        { provide: TokenVersionService, useValue: tokenVersions },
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
      await service.updateUser(1, { mail: 'new@b.c' } as any);
      expect(tokenVersions.revoke).toHaveBeenCalledWith(1);
    });

    it('keeps the tokens for an unchanged email or other fields', async () => {
      await service.updateUser(1, { mail: 'a@b.c', name: 'A' } as any);
      await service.updateUser(1, { lastConnectedAt: new Date() } as any);
      expect(tokenVersions.revoke).not.toHaveBeenCalled();
    });

    it('drops the cached state of a deleted user', async () => {
      repo.delete.mockResolvedValue({ affected: 1 } as any);
      await service.deleteUser(1);
      expect(tokenVersions.forget).toHaveBeenCalledWith(1);
    });
  });
});
