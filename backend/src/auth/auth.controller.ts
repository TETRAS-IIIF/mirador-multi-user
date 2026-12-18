import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Request as ExpressRequest, Response } from 'express';
import { AuthService, OidcCallbackParams } from './auth.service';
import {
  decodeOidcLoginChecks,
  encodeOidcLoginChecks,
  oidcLoginCookieName,
  oidcLoginCookieOptions,
  readCookie,
} from './oidc-login-cookie';
import { loginDto } from './dto/login.dto';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from './auth.guard';
import { TokenVersionService } from '../token-version/token-version.service';
import { AuthThrottle } from '../config/throttle';
import {
  ForgotPasswordDto,
  NEUTRAL_EMAIL_ANSWER,
} from './dto/email-request.dto';
import { ApiTokenAccess } from '../api-token/api-token.decorators';
import { Public } from './public.decorator';

@ApiBearerAuth()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenVersions: TokenVersionService,
  ) {}

  @ApiOperation({ summary: 'Login with your credentials' })
  @HttpCode(HttpStatus.OK)
  @AuthThrottle()
  @Public()
  @Post('login')
  async signIn(@Body() signInDto: loginDto, @Req() req: ExpressRequest) {
    return this.authService.signIn(
      signInDto.mail,
      signInDto.password,
      signInDto.isImpersonate,
      { ip: req.ip, userAgent: req.headers['user-agent'] },
    );
  }

  @ApiOperation({ summary: 'get your profile' })
  @UseGuards(AuthGuard)
  @ApiTokenAccess()
  @Get('profile')
  getProfile(@Request() req) {
    return this.authService.findProfile(req.user.sub);
  }

  @ApiOperation({
    summary:
      'Send a password reset link. Same answer whether or not the account exists',
  })
  @HttpCode(200)
  @AuthThrottle()
  @Public()
  @Post('forgot-password')
  forgotPassword(@Body() { email }: ForgotPasswordDto) {
    this.authService.forgotPassword(email);
    return NEUTRAL_EMAIL_ANSWER;
  }

  @ApiOperation({ summary: 'reset password' })
  @HttpCode(200)
  @AuthThrottle()
  @Public()
  @Post('reset-password')
  async resetPassword(
    @Body() { token, password }: { token: string; password: string },
  ): Promise<void> {
    return this.authService.resetPassword(token, password);
  }
  @ApiOperation({ summary: 'get oidc logout url' })
  @Get('/logout-url')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  getLogoutUrl() {
    return this.authService.gettingOidcDisconnectUrl();
  }

  @ApiOperation({
    summary:
      'log out everywhere: revoke every token of the user, this one included',
  })
  @Post('/logout-all')
  @UseGuards(AuthGuard)
  @HttpCode(200)
  async logoutEverywhere(@Request() req) {
    await this.tokenVersions.revoke(req.user.sub);
    // Also end the OpenID Connect session when that login is enabled.
    const oidc = await this.authService.gettingOidcDisconnectUrl();
    return { url: oidc ? oidc.url : null };
  }

  @ApiOperation({
    summary:
      'Start an OpenID Connect login (PKCE, state, nonce) and redirect to the provider',
  })
  @AuthThrottle()
  @Public()
  @Get('oidc/login')
  async startOidcLogin(
    @Query('redirect_uri') redirectUri: string | undefined,
    @Res() res: Response,
  ) {
    const { url, checks } = await this.authService.buildOidcLoginRequest(
      typeof redirectUri === 'string' ? redirectUri : undefined,
    );
    res.cookie(
      oidcLoginCookieName(),
      encodeOidcLoginChecks(checks),
      oidcLoginCookieOptions(),
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(HttpStatus.FOUND, url);
  }

  @ApiOperation({
    summary: 'Exchange the OpenID Connect code of a login started by MMU',
  })
  @AuthThrottle()
  @Public()
  @Post('openid-exchange')
  async exchangeCode(
    @Body() body: OidcCallbackParams,
    @Req() req: ExpressRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const name = oidcLoginCookieName();
    const cookie = readCookie(req.headers.cookie, name);
    const checks = decodeOidcLoginChecks(cookie);
    if (cookie !== undefined) {
      // One exchange per login cookie, whatever the outcome.
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { maxAge, ...clearOptions } = oidcLoginCookieOptions();
      res.clearCookie(name, clearOptions);
    }
    const token = await this.authService.exchangeOidcCode(
      {
        code: body?.code,
        state: body?.state,
        iss: body?.iss,
        redirectUri: body?.redirectUri,
      },
      checks,
      { ip: req.ip, userAgent: req.headers['user-agent'] },
    );
    return { access_token: token };
  }
}
