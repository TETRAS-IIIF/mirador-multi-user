import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { UsersService } from '../BaseEntities/users/users.service';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { EmailServerService } from '../utils/email/email.service';
import { ImpersonationService } from '../impersonation/impersonation.service';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { PASSWORD_MINIMUM_LENGTH } from './utils';
import { Language } from '../utils/email/utils';
import { LinkUserGroupService } from '../LinkModules/link-user-group/link-user-group.service';
import { Issuer, TokenSet } from 'openid-client';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';

@Injectable()
export class AuthService {
  private readonly logger = new CustomLogger();

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly emailService: EmailServerService,
    private readonly impersonationService: ImpersonationService,
    private readonly linkUserGroupService: LinkUserGroupService,
    @Inject(forwardRef(() => SettingsService))
    private readonly settingsService: SettingsService,
    private readonly subscriptionCheck: SubscriptionCheckService,
  ) {}

  async signIn(
    mail: string,
    pass: string,
    isImpersonate: string,
  ): Promise<{ access_token: string }> {
    try {
      if (isImpersonate != undefined) {
        const impersonation =
          await this.impersonationService.validateToken(isImpersonate);
        if (!impersonation) {
          throw new UnauthorizedException('token is invalid');
        }
        const user = await this.usersService.findOneByMail(
          impersonation.user.mail,
        );
        if (!user) {
          throw new ForbiddenException();
        }
        const payload = {
          sub: user.id,
          user: user.name,
          isEmailConfirmed: user.isEmailConfirmed,
          termsValidatedAt: user.termsValidatedAt,
          tv: user.tokenVersion ?? 0,
        };

        return {
          access_token: await this.jwtService.signAsync(payload),
        };
      }

      const user = await this.usersService.findOneByMail(mail);

      if (!user) {
        throw new UnauthorizedException();
      }

      const isMatch = await bcrypt.compare(pass, user.password);

      if (!isMatch) {
        throw new UnauthorizedException();
      }
      const subscriptionClaims = await this.subscriptionCheck.checkLogin(
        user.mail,
        user._isAdmin,
      );
      await this.usersService.updateUser(user.id, {
        lastConnectedAt: new Date(),
        loginCounter: user.loginCounter + 1,
      });
      const payload = {
        sub: user.id,
        user: user.name,
        isEmailConfirmed: user.isEmailConfirmed,
        termsValidatedAt: user.termsValidatedAt,
        tv: user.tokenVersion ?? 0,
        ...subscriptionClaims,
      };
      const BUSINESS_ALERT_ACTIVATED = await this.settingsService.get(
        SettingKeys.BUSINESS_ALERT_ACTIVATED,
      );
      if (BUSINESS_ALERT_ACTIVATED == 'true') {
        const currentDate = new Date();
        const formattedDate = currentDate.toLocaleString();
        await this.emailService.sendMail({
          subject: `New user logged at ${formattedDate}`,
          to: process.env.ADMIN_MAIL,
          text: `A new user has logged in : ${user.name} (${user.mail}) at ${formattedDate}`,
          body: `
      <p>A new user has been created.</p>
      <ul>
        <li><strong>Name:</strong> ${user.name}</li>
        <li><strong>Email:</strong> ${user.mail}</li>
        <li><strong>User ID:</strong> ${user.id}</li>
        <li><strong>Date:</strong> ${formattedDate}</li>
      </ul>
    `,
        });
      }
      return {
        access_token: await this.jwtService.signAsync(payload),
      };
    } catch (error) {
      const logger = new CustomLogger();
      logger.debug('Error on auth/login ' + error.message);
      if (
        error instanceof UnauthorizedException ||
        SubscriptionCheckService.isSubscriptionError(error)
      ) {
        throw error;
      } else {
        this.logger.error(error.message, error.stack);
        throw new InternalServerErrorException(
          'An error occurred while signing in',
        );
      }
    }
  }

  async forgotPassword(email: string): Promise<void> {
    try {
      const user = await this.usersService.findOneByMail(email);
      if (!user) {
        throw new NotFoundException(`No user found for email: ${email}`);
      }
      const { mail, name } = user;

      const payload = { mail, name };

      const token = this.jwtService.sign(payload, {
        secret: process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET,
        expiresIn: `900s`,
      });
      await this.usersService.updateUser(user.id, { resetToken: token });

      await this.emailService.sendResetPasswordLink({
        to: user.mail,
        userName: user.name,
        token: token,
        language: user.preferredLanguage,
      });
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      if (error instanceof NotFoundException) {
        throw error;
      }
      throw new InternalServerErrorException(
        `an error occurred`,
        error.message,
      );
    }
  }

  async decodeConfirmationToken(token: string) {
    try {
      const payload = await this.jwtService.verify(token, {
        secret: process.env.JWT_EMAIL_VERIFICATION_TOKEN_SECRET,
      });
      if (
        typeof payload === 'object' &&
        'mail' in payload &&
        'name' in payload
      ) {
        return { mail: payload.mail, name: payload.name };
      }
      throw new BadRequestException();
    } catch (error) {
      if (error?.name === 'TokenExpiredError') {
        this.logger.error(error.message, error.stack);
        throw new BadRequestException('Email confirmation token expired');
      }
      this.logger.error(error.message, error.stack);
      throw new BadRequestException('Bad confirmation token');
    }
  }

  async resetPassword(token: string, password: string): Promise<void> {
    try {
      if (password.length < PASSWORD_MINIMUM_LENGTH) {
        throw new BadRequestException(
          `password must be at least ${PASSWORD_MINIMUM_LENGTH} characters`,
        );
      }
      const decodeData = await this.decodeConfirmationToken(token);

      const user = await this.usersService.findOneByMail(decodeData.mail);
      if (!user) {
        throw new NotFoundException(
          `No user found for email: ${decodeData.mail}`,
        );
      }

      if (token === user.resetToken) {
        const salt = await bcrypt.genSalt();
        const hashedPassword = await bcrypt.hash(password, salt);
        await this.usersService.updateUser(user.id, {
          password: hashedPassword,
          resetToken: null,
        });
      } else {
        throw new UnauthorizedException('invalid token');
      }
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(error.message);
    }
  }

  async findProfile(id: number) {
    try {
      const user = await this.usersService.findOne(id);
      if (!user) {
        throw new UnauthorizedException('User not found');
      }
      return {
        id: user.id,
        mail: user.mail,
        name: user.name,
        _isAdmin: user._isAdmin,
        preferredLanguage: user.preferredLanguage,
        termsValidatedAt: user.termsValidatedAt,
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      throw new InternalServerErrorException(error.message);
    }
  }

  async exchangeOidcCode(code: string, redirectUri: string): Promise<string> {
    try {
      const issuer = await Issuer.discover(process.env.OIDC_ISSUER);
      const client = new issuer.Client({
        client_id: process.env.OIDC_CLIENT_ID,
        client_secret: process.env.OIDC_CLIENT_SECRET,
        redirect_uris: [redirectUri],
        response_types: ['code'],
      });

      const params = {
        code,
        iss: process.env.OIDC_ISSUER,
      };

      const tokenSet: TokenSet = await client.callback(redirectUri, params);
      const userinfo = await client.userinfo(tokenSet.access_token);

      let user = await this.usersService.findOneByMail(userinfo.email);
      const subscriptionClaims = await this.subscriptionCheck.checkLogin(
        userinfo.email,
        Boolean(user?._isAdmin),
      );
      if (!user) {
        user = await this.linkUserGroupService.createUser({
          mail: userinfo.email,
          name: userinfo.name || userinfo.preferred_username,
          password: '',
          preferredLanguage:
            userinfo.locale === Language.FRENCH
              ? Language.FRENCH
              : Language.ENGLISH,
          Projects: null,
          isEmailConfirmed: true,
          oidcCreation: true,
        });
      }
      const BUSINESS_ALERT_ACTIVATED = await this.settingsService.get(
        SettingKeys.BUSINESS_ALERT_ACTIVATED,
      );

      if (BUSINESS_ALERT_ACTIVATED == 'true') {
        const currentDate = new Date();
        const formattedDate = currentDate.toLocaleString();
        await this.emailService.sendMail({
          subject: `New user logged in OIDC at ${formattedDate}`,
          to: process.env.ADMIN_MAIL,
          text: `A new user has logged in with oidc provider: ${user.name} (${user.mail}) at ${formattedDate}`,
          body: `
      <p>A new user has been created.</p>
      <ul>
        <li><strong>Name:</strong> ${user.name}</li>
        <li><strong>Email:</strong> ${user.mail}</li>
        <li><strong>User ID:</strong> ${user.id}</li>
        <li><strong>Date:</strong> ${formattedDate}</li>
        
      </ul>
    `,
        });
      }

      return this.jwtService.sign({
        sub: user.id,
        email: user.mail,
        isEmailConfirmed: user.isEmailConfirmed,
        termsValidatedAt: user.termsValidatedAt,
        tv: user.tokenVersion ?? 0,
        ...subscriptionClaims,
      });
    } catch (error) {
      if (SubscriptionCheckService.isSubscriptionError(error)) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      await this.emailService.sendInternalServerErrorNotification({
        body: undefined,
        method: '',
        stack: '',
        timestamp: new Date().toISOString(),
        url: '',
        user: { email: '', id: 0, name: '' },
        message: `an error occured while creating or login user with openIdConnect protocol with OIDC_CLIENT_ID : ${process.env.OIDC_CLIENT_ID}, redirectUri : ${redirectUri}
, error : ${error}`,
      });
    }
  }

  async gettingOidcDisconnectUrl() {
    try {
      const settingOIDC = await this.settingsService.get(
        SettingKeys.OPENID_CONNECTION,
      );
      const isEnabled = settingOIDC === 'true';
      if (isEnabled) {
        const clientId = process.env.OIDC_CLIENT_ID;
        const frontendUrl = process.env.FRONTEND_URL;
        const redirectUri = encodeURIComponent(frontendUrl);
        const logoutUrl = `${process.env.OIDC_ISSUER}/protocol/openid-connect/logout?client_id=${clientId}&post_logout_redirect_uri=${redirectUri}`;

        return {
          url: logoutUrl,
        };
      } else {
        return false;
      }
    } catch (error) {
      this.logger.error(error.message, error.stack);
    }
  }
}
