import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { TokenVersionService } from './token-version.service';

describe('TokenVersionService', () => {
  let repo: { findOne: jest.Mock; increment: jest.Mock };
  let service: TokenVersionService;
  const row = (tokenVersion: number, isEmailConfirmed = true) => ({
    id: 1,
    tokenVersion,
    isEmailConfirmed,
  });

  beforeEach(() => {
    delete process.env.TOKEN_VERSION_CACHE_SECONDS;
    repo = { findOne: jest.fn(), increment: jest.fn() };
    service = new TokenVersionService(repo as any);
  });

  it('accepts a token with the current version', async () => {
    repo.findOne.mockResolvedValue(row(2));
    await expect(service.checkToken({ sub: 1, tv: 2 })).resolves.toBe(
      undefined,
    );
  });

  it('accepts a token without tv as version 0', async () => {
    repo.findOne.mockResolvedValue(row(0));
    await expect(service.checkToken({ sub: 1 })).resolves.toBe(undefined);
  });

  it('refuses a token without tv once the version was raised', async () => {
    repo.findOne.mockResolvedValue(row(1));
    await expect(service.checkToken({ sub: 1 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses an older version, a deleted user and a bad sub', async () => {
    repo.findOne.mockResolvedValueOnce(row(3));
    await expect(service.checkToken({ sub: 1, tv: 2 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    repo.findOne.mockResolvedValueOnce(null);
    await expect(service.checkToken({ sub: 2, tv: 0 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.checkToken({ sub: 'x' })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses an unconfirmed user with 403', async () => {
    repo.findOne.mockResolvedValue(row(0, false));
    await expect(service.checkToken({ sub: 1 })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('refuses a suspended user with 401, even with a current token', async () => {
    repo.findOne.mockResolvedValue({ ...row(0), suspendedAt: new Date() });
    await expect(service.checkToken({ sub: 1, tv: 0 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('caches the lookup and drops it on revoke', async () => {
    repo.findOne.mockResolvedValue(row(0));
    await service.checkToken({ sub: 1, tv: 0 });
    await service.checkToken({ sub: 1, tv: 0 });
    expect(repo.findOne).toHaveBeenCalledTimes(1);

    repo.findOne.mockResolvedValue(row(1));
    await expect(service.revoke(1)).resolves.toBe(1);
    expect(repo.increment).toHaveBeenCalledWith({ id: 1 }, 'tokenVersion', 1);
    await expect(service.checkToken({ sub: 1, tv: 0 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('does not cache with TOKEN_VERSION_CACHE_SECONDS=0', async () => {
    process.env.TOKEN_VERSION_CACHE_SECONDS = '0';
    repo.findOne.mockResolvedValue(row(0));
    await service.checkToken({ sub: 1 });
    await service.checkToken({ sub: 1 });
    expect(repo.findOne).toHaveBeenCalledTimes(2);
    delete process.env.TOKEN_VERSION_CACHE_SECONDS;
  });
});
