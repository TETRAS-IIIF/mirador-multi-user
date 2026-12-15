import { Test, TestingModule } from '@nestjs/testing';
import { ImpersonationService } from './impersonation.service';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Impersonation } from './entities/impersonation.entity';
import { Repository } from 'typeorm';
import { UsersService } from '../BaseEntities/users/users.service';
import { JwtService } from '@nestjs/jwt';
import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ImpersonateDto } from './dto/impersonateDto';
import { SettingsService } from '../BaseEntities/setting/setting.service';

jest.mock('uuid', () => ({
  v4: jest.fn(() => 'uuid-token'),
}));

const mockRepo = {
  create: jest.fn(),
  save: jest.fn(),
  findOne: jest.fn(),
  update: jest.fn(),
} as unknown as jest.Mocked<Repository<Impersonation>>;

const mockUsersService = {
  findAdminUser: jest.fn(),
  findOne: jest.fn(),
} as unknown as jest.Mocked<UsersService>;

const mockJwtService = {
  signAsync: jest.fn(),
} as unknown as jest.Mocked<JwtService>;

const mockSettingsService = {
  get: jest.fn(),
} as unknown as jest.Mocked<SettingsService>;

// ── Helpers ────────────────────────────────────────────────────────────────────
const futureDate = () => new Date(Date.now() + 60_000);

const makeDto = (token: string, userId = 2): ImpersonateDto => ({
  token,
  userId,
});

const makeValidImpersonation = () =>
  ({
    id: 'imp-1',
    token: 'uuid-token',
    used: false,
    exchangeBefore: futureDate(),
    user: {
      id: 2,
      name: 'John Doe',
      isEmailConfirmed: true,
      termsValidatedAt: null,
    },
    adminUser: { id: 1 },
  }) as any;

describe('ImpersonationService', () => {
  let service: ImpersonationService;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ImpersonationService,
        { provide: getRepositoryToken(Impersonation), useValue: mockRepo },
        { provide: UsersService, useValue: mockUsersService },
        { provide: JwtService, useValue: mockJwtService },
        { provide: SettingsService, useValue: mockSettingsService },
      ],
    }).compile();

    mockSettingsService.get.mockResolvedValue('true');

    service = module.get<ImpersonationService>(ImpersonationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ─────────────────────────────────────────────
  // initiateImpersonation
  // ─────────────────────────────────────────────
  describe('initiateImpersonation', () => {
    it('should create and save impersonation and return oidcLogoutUrl', async () => {
      const adminUser = { id: 1, isAdmin: true } as any;
      const user = { id: 2 } as any;
      const created = { id: 'imp-1' } as any;
      const saved = { id: 'imp-1', token: 'uuid-token' } as any;

      mockUsersService.findAdminUser.mockResolvedValue(adminUser);
      mockUsersService.findOne.mockResolvedValue(user);
      mockRepo.create.mockReturnValue(created);
      mockRepo.save.mockResolvedValue(saved);

      const result = await service.initiateImpersonation(1, 2);

      expect(mockUsersService.findAdminUser).toHaveBeenCalledWith(1);
      expect(mockUsersService.findOne).toHaveBeenCalledWith(2);
      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          adminUser,
          user,
          token: 'uuid-token',
          used: false,
          exchangeBefore: expect.any(Date),
        }),
      );
      expect(mockRepo.save).toHaveBeenCalledWith(created);
      expect(result).toHaveProperty('oidcLogoutUrl');
      expect(typeof result.oidcLogoutUrl).toBe('string');
    });

    it('refuses to impersonate a suspended account (409), and creates no token', async () => {
      mockUsersService.findAdminUser.mockResolvedValue({ id: 1 } as any);
      mockUsersService.findOne.mockResolvedValue({
        id: 2,
        suspendedAt: new Date(),
      } as any);
      await expect(service.initiateImpersonation(1, 2)).rejects.toMatchObject({
        status: 409,
      });
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it('should embed token and userId in the oidcLogoutUrl', async () => {
      const adminUser = { id: 1, isAdmin: true } as any;
      const user = { id: 2 } as any;
      const created = { id: 'imp-1' } as any;

      mockUsersService.findAdminUser.mockResolvedValue(adminUser);
      mockUsersService.findOne.mockResolvedValue(user);
      mockRepo.create.mockReturnValue(created);
      mockRepo.save.mockResolvedValue(created);

      const result = await service.initiateImpersonation(1, 2);

      expect(result.oidcLogoutUrl).toContain('uuid-token');
      expect(result.oidcLogoutUrl).toContain('2');
    });

    it('should throw ForbiddenException when the caller is not an admin', async () => {
      mockUsersService.findAdminUser.mockResolvedValue(null);

      await expect(service.initiateImpersonation(1, 2)).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      expect(mockUsersService.findOne).not.toHaveBeenCalled();
      expect(mockRepo.create).not.toHaveBeenCalled();
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it('should throw BadRequestException without a valid target user id', async () => {
      await expect(
        service.initiateImpersonation(1, undefined as any),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when target user not found', async () => {
      mockUsersService.findAdminUser.mockResolvedValue({ id: 1 } as any);
      mockUsersService.findOne.mockResolvedValue(null);

      await expect(service.initiateImpersonation(1, 2)).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(mockRepo.create).not.toHaveBeenCalled();
      expect(mockRepo.save).not.toHaveBeenCalled();
    });

    it('should throw InternalServerErrorException when repository save fails', async () => {
      mockUsersService.findAdminUser.mockResolvedValue({ id: 1 } as any);
      mockUsersService.findOne.mockResolvedValue({ id: 2 } as any);
      mockRepo.create.mockReturnValue({ id: 'imp-1' } as any);
      mockRepo.save.mockRejectedValue(new Error('DB error'));

      await expect(service.initiateImpersonation(1, 2)).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
    });

    it('should skip the OIDC redirect and return an access_token directly when OIDC is not enabled', async () => {
      const adminUser = { id: 1, isAdmin: true } as any;
      const user = { id: 2, name: 'John Doe', isEmailConfirmed: true } as any;
      const created = { id: 'imp-1', token: 'uuid-token' } as any;

      mockSettingsService.get.mockResolvedValue('false');
      mockUsersService.findAdminUser.mockResolvedValue(adminUser);
      mockUsersService.findOne.mockResolvedValue(user);
      mockRepo.create.mockReturnValue(created);
      mockRepo.save.mockResolvedValueOnce(created);
      mockRepo.update.mockResolvedValue({ affected: 1 } as any);
      mockRepo.findOne.mockResolvedValue({
        ...created,
        used: true,
        user,
        adminUser,
      });
      mockJwtService.signAsync.mockResolvedValue('signed-jwt');

      const result = await service.initiateImpersonation(1, 2);

      expect(result).toEqual({ access_token: 'signed-jwt' });
      expect(result.oidcLogoutUrl).toBeUndefined();
    });
  });

  // ─────────────────────────────────────────────
  // consumeToken
  // ─────────────────────────────────────────────
  describe('consumeToken', () => {
    it('marks the token used with one conditional UPDATE and returns the record', async () => {
      const imp = makeValidImpersonation();
      mockRepo.update.mockResolvedValue({ affected: 1 } as any);
      mockRepo.findOne.mockResolvedValue(imp);

      const before = Date.now();
      const result = await service.consumeToken('uuid-token');
      const after = Date.now();

      expect(mockRepo.update).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'uuid-token', used: false }),
        { used: true },
      );
      // Only a token that expires after now may be consumed.
      const [criteria] = mockRepo.update.mock.calls[0] as any[];
      expect(criteria.exchangeBefore.type).toBe('moreThan');
      const limit = (criteria.exchangeBefore.value as Date).getTime();
      expect(limit).toBeGreaterThanOrEqual(before);
      expect(limit).toBeLessThanOrEqual(after);
      expect(mockRepo.findOne).toHaveBeenCalledWith({
        where: { token: 'uuid-token' },
        relations: { user: true, adminUser: true },
      });
      expect(result).toEqual(imp);
    });

    it('throws UnauthorizedException when no unused, unexpired token matched', async () => {
      mockRepo.update.mockResolvedValue({ affected: 0 } as any);

      await expect(service.consumeToken('used-token')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(mockRepo.findOne).not.toHaveBeenCalled();
    });

    it.each([
      ['target user', { user: null }],
      ['admin user', { adminUser: null }],
    ])(
      'throws UnauthorizedException when the %s of the token is gone',
      async (_label, missing) => {
        mockRepo.update.mockResolvedValue({ affected: 1 } as any);
        mockRepo.findOne.mockResolvedValue({
          ...makeValidImpersonation(),
          ...missing,
        });

        await expect(service.consumeToken('uuid-token')).rejects.toBeInstanceOf(
          UnauthorizedException,
        );
      },
    );

    it('throws BadRequestException without a token', async () => {
      await expect(
        service.consumeToken(undefined as any),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mockRepo.update).not.toHaveBeenCalled();
    });
  });

  // ─────────────────────────────────────────────
  // impersonateUserData
  // ─────────────────────────────────────────────
  describe('impersonateUserData', () => {
    beforeEach(() => {
      mockRepo.update.mockResolvedValue({ affected: 1 } as any);
      mockRepo.findOne.mockResolvedValue(makeValidImpersonation());
      mockJwtService.signAsync.mockResolvedValue('signed-jwt');
    });

    it('should return access_token for a valid token', async () => {
      const result = await service.impersonateUserData(makeDto('uuid-token'));

      expect(result).toEqual({ access_token: 'signed-jwt' });
    });

    it('should sign a JWT carrying the impersonating admin id', async () => {
      await service.impersonateUserData(makeDto('uuid-token'));

      expect(mockJwtService.signAsync).toHaveBeenCalledWith({
        sub: 2,
        user: 'John Doe',
        isEmailConfirmed: true,
        termsValidatedAt: null,
        impersonatedBy: 1,
        tv: 0,
      });
    });

    it('should refuse a token that is unknown, used or expired with 401', async () => {
      mockRepo.update.mockResolvedValue({ affected: 0 } as any);

      await expect(
        service.impersonateUserData(makeDto('uuid-token')),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(mockJwtService.signAsync).not.toHaveBeenCalled();
    });

    it('should throw InternalServerErrorException when jwtService.signAsync fails', async () => {
      mockJwtService.signAsync.mockRejectedValue(new Error('JWT error'));

      await expect(
        service.impersonateUserData(makeDto('uuid-token')),
      ).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('should not call usersService.findOne', async () => {
      await service.impersonateUserData(makeDto('uuid-token'));

      expect(mockUsersService.findOne).not.toHaveBeenCalled();
    });
  });
});
