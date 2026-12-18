import {
  Controller,
  Get,
  INestApplication,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { TokenVersionService } from '../token-version/token-version.service';
import { AuthGuard } from './auth.guard';
import { LoginRequiredGuard } from './login-required.guard';
import { Public } from './public.decorator';

@Controller()
class RoutesController {
  @Get('forgotten')
  forgotten() {
    return 'ok';
  }

  @UseGuards(AuthGuard)
  @Get('guarded')
  guarded() {
    return 'ok';
  }

  @Public()
  @Get('public')
  open() {
    return 'ok';
  }
}

describe('LoginRequiredGuard', () => {
  let app: INestApplication;
  const checkToken = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [RoutesController],
      providers: [
        { provide: APP_GUARD, useClass: LoginRequiredGuard },
        { provide: TokenVersionService, useValue: { checkToken } },
        {
          provide: JwtService,
          useValue: {
            verifyAsync: async (token: string) => {
              if (token !== 'valid') {
                throw new UnauthorizedException();
              }
              return { sub: 1, isEmailConfirmed: true };
            },
          },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });
  afterAll(() => app.close());
  beforeEach(() => checkToken.mockClear());

  const get = (path: string, token?: string) => {
    const call = request(app.getHttpServer()).get(path);
    return token ? call.set('Authorization', `Bearer ${token}`) : call;
  };

  it.each(['/forgotten', '/guarded'])(
    '%s needs a valid login, checked once',
    async (path) => {
      await get(path).expect(401);
      await get(path, 'wrong').expect(401);
      expect(checkToken).not.toHaveBeenCalled();
      await get(path, 'valid').expect(200);
      expect(checkToken).toHaveBeenCalledTimes(1);
    },
  );

  it('a @Public() route is open, even with an expired token', async () => {
    await get('/public').expect(200);
    await get('/public', 'wrong').expect(200);
  });
});
