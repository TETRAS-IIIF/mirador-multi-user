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
import {
  ForgotPasswordDto,
  NEUTRAL_EMAIL_ANSWER,
} from './dto/email-request.dto';

@ApiBearerAuth()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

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

  @ApiOperation({
    summary:
      'Send a password reset link. Same answer whether or not the account exists',
  })
  @HttpCode(200)
  @Post('forgot-password')
  forgotPassword(@Body() { email }: ForgotPasswordDto) {
    this.authService.forgotPassword(email);
    return NEUTRAL_EMAIL_ANSWER;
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

  @Post('openid-exchange')
  async exchangeCode(@Body() body: { code: string; redirectUri: string }) {
    const token = await this.authService.exchangeOidcCode(
      body.code,
      body.redirectUri,
    );
    return { access_token: token };
  }
}
