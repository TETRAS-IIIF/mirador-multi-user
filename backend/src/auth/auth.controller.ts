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
import { AuthThrottle } from '../config/throttle';

@ApiBearerAuth()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @ApiOperation({ summary: 'Login with your credentials' })
  @HttpCode(HttpStatus.OK)
  @AuthThrottle()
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
  @AuthThrottle()
  @Post('forgot-password')
  async forgotPassword(@Body() { email }: { email: string }): Promise<void> {
    return this.authService.forgotPassword(email);
  }

  @ApiOperation({ summary: 'reset password' })
  @HttpCode(200)
  @AuthThrottle()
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

  @AuthThrottle()
  @Post('openid-exchange')
  async exchangeCode(@Body() body: { code: string; redirectUri: string }) {
    const token = await this.authService.exchangeOidcCode(
      body.code,
      body.redirectUri,
    );
    return { access_token: token };
  }
}
