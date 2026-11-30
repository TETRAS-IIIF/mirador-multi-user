import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { loginDto } from './dto/login.dto';
import { ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { AuthGuard } from './auth.guard';
import { TokenVersionService } from '../token-version/token-version.service';

@ApiBearerAuth()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenVersions: TokenVersionService,
  ) {}

  @ApiOperation({ summary: 'Login with your credentials' })
  @HttpCode(HttpStatus.OK)
  @Post('login')
  async signIn(@Body() signInDto: loginDto) {
    return this.authService.signIn(
      signInDto.mail,
      signInDto.password,
      signInDto.isImpersonate,
    );
  }

  @ApiOperation({ summary: 'get your profile' })
  @UseGuards(AuthGuard)
  @Get('profile')
  getProfile(@Request() req) {
    return this.authService.findProfile(req.user.sub);
  }

  @ApiOperation({ summary: 'send recovery password link' })
  @HttpCode(200)
  @Post('forgot-password')
  async forgotPassword(@Body() { email }: { email: string }): Promise<void> {
    return this.authService.forgotPassword(email);
  }

  @ApiOperation({ summary: 'reset password' })
  @HttpCode(200)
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

  @Post('openid-exchange')
  async exchangeCode(@Body() body: { code: string; redirectUri: string }) {
    const token = await this.authService.exchangeOidcCode(
      body.code,
      body.redirectUri,
    );
    return { access_token: token };
  }
}
