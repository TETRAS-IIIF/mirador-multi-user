import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { UsersService } from '../BaseEntities/users/users.service';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { EmailServerService } from '../utils/email/email.service';
import { ImpersonationService } from '../impersonation/impersonation.service';
import { ImpersonateDto } from '../impersonation/dto/impersonateDto';
import { CustomLogger } from '../utils/Logger/CustomLogger.service';
import { allowedOidcRedirectUris } from './utils';
import { assertPasswordPolicy } from './password-policy';
import { Language } from '../utils/email/utils';
import { LinkUserGroupService } from '../LinkModules/link-user-group/link-user-group.service';
import { Issuer, TokenSet, UserinfoResponse } from 'openid-client';
import { User } from '../BaseEntities/users/entities/user.entity';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';

let dummyHash: Promise<string> | undefined;

/**
 * A bcrypt hash of a random password, with the default cost used for real
 * accounts (`bcrypt.genSalt()`), computed once.
 */
function dummyPasswordHash(): Promise<string> {
  dummyHash ??= bcrypt
    .genSalt()
    .then((salt) => bcrypt.hash(randomBytes(32).toString('hex'), salt));
  return dummyHash;
}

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
  ) {}

  async signIn(
    mail: string,
    pass: string,
    isImpersonate: string,
  ): Promise<{ access_token: string }> {
    try {
      if (isImpersonate != undefined) {
        // Same single-use exchange as POST /auth/impersonate/callback.
        return await this.impersonationService.impersonateUserData({
          token: isImpersonate,
        } as ImpersonateDto);
      }

      // Accounts created by OIDC login store the hash of an empty password:
      // an empty password must never open them.
      if (typeof pass !== 'string' || pass.length === 0) {
        throw new UnauthorizedException();
      }

      const user = await this.usersService.findOneByMail(mail);

      if (!user) {
        // Spend the same bcrypt time as for a real account, so the response
        // time does not tell whether the email is registered.
        await bcrypt.compare(pass, await dummyPasswordHash());
        throw new UnauthorizedException();
      }

      const isMatch = await bcrypt.compare(pass, user.password);

      if (!isMatch) {
        throw new UnauthorizedException();
      }

      // When password login is turned off, only admins may still use it, so
      // that a misconfigured identity provider cannot lock them out.
      const classicAuthentication = await this.settingsService.get(
        SettingKeys.CLASSIC_AUTHENTICATION,
      );
      if (classicAuthentication !== 'true' && !user._isAdmin) {
        throw new ForbiddenException('Password login is disabled');
      }
      await this.usersService.updateUser(user.id, {
        lastConnectedAt: new Date(),
        loginCounter: user.loginCounter + 1,
      });
      const payload = {
        sub: user.id,
        user: user.name,
        isEmailConfirmed: user.isEmailConfirmed,
        termsValidatedAt: user.termsValidatedAt,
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
      if (error instanceof HttpException) {
        throw error;
      } else {
        this.logger.error(error.message, error.stack);
        throw new InternalServerErrorException(
          'An error occurred while signing in',
        );
      }
    }
  }

  /**
   * Public "forgot password" request. Returns at once, with nothing telling
   * whether the address belongs to an account: the lookup, the token and the
   * mail run in the background (so the response time does not depend on it
   * either), and failures are only logged.
   */
  forgotPassword(email: unknown): void {
    if (typeof email !== 'string' || email.length === 0) {
      return;
    }
    void this.sendResetLinkIfAccountExists(email).catch((error) =>
      this.logger.error(error.message, error.stack),
    );
  }

  async sendResetLinkIfAccountExists(email: string): Promise<void> {
    const user = await this.usersService.findOneByMail(email);
    if (!user) {
      return;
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
      // Length rules first, so a bad password is reported before the token
      // is checked; the "differs from the email" rule needs the token.
      assertPasswordPolicy(password);
      const decodeData = await this.decodeConfirmationToken(token);
      assertPasswordPolicy(password, decodeData.mail);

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
      if (
        error instanceof BadRequestException ||
        error instanceof UnauthorizedException
      ) {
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

  /** OIDC login is offered only when enabled in settings and configured. */
  async isOidcEnabled(): Promise<boolean> {
    if (!process.env.OIDC_ISSUER || !process.env.OIDC_CLIENT_ID) {
      return false;
    }
    return (
      (await this.settingsService.get(SettingKeys.OPENID_CONNECTION)) === 'true'
    );
  }

  /** True for an account created by OIDC login (its password is empty). */
  private async isOidcCreatedAccount(user: User): Promise<boolean> {
    try {
      return (
        Boolean(user.password) && (await bcrypt.compare('', user.password))
      );
    } catch {
      return false;
    }
  }

  /**
   * Exchanges an OIDC authorization code for an MMU access token.
   *
   * - 404 when OIDC login is disabled or not configured.
   * - 400 when `redirectUri` is not one of `allowedOidcRedirectUris()`.
   * - 401 when the provider refuses the code or returns no email.
   * - 403 when the email matches an existing password account but the
   *   provider does not say the email is verified (`email_verified`).
   *   Accounts created by OIDC login, and new accounts, are not affected.
   */
  async exchangeOidcCode(code: string, redirectUri: string): Promise<string> {
    if (!(await this.isOidcEnabled())) {
      throw new NotFoundException();
    }
    if (typeof code !== 'string' || code.length === 0) {
      throw new BadRequestException('code is required');
    }
    if (
      typeof redirectUri !== 'string' ||
      !allowedOidcRedirectUris().includes(redirectUri)
    ) {
      throw new BadRequestException('redirectUri is not allowed');
    }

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

      let tokenSet: TokenSet;
      let userinfo: UserinfoResponse;
      try {
        tokenSet = await client.callback(redirectUri, params);
        userinfo = await client.userinfo(tokenSet.access_token);
      } catch (error) {
        this.logger.warn(`OIDC code exchange refused: ${error.message}`);
        throw new UnauthorizedException('OpenID Connect login failed');
      }

      if (typeof userinfo.email !== 'string' || !userinfo.email) {
        throw new UnauthorizedException('The identity provider sent no email');
      }
      const idTokenClaims = tokenSet.id_token ? tokenSet.claims() : undefined;
      const emailVerified =
        (userinfo.email_verified ?? idTokenClaims?.email_verified) === true;

      let user = await this.usersService.findOneByMail(userinfo.email);
      if (user && !emailVerified && !(await this.isOidcCreatedAccount(user))) {
        this.logger.warn(
          `OIDC login refused for existing account ${user.id}: email not verified by the provider`,
        );
        throw new ForbiddenException(
          'Your email address is not verified by the identity provider',
        );
      }
      if (!user) {
        user = await this.linkUserGroupService.createUser({
          mail: userinfo.email,
          name: userinfo.name || userinfo.preferred_username,
          password: '',
          preferredLanguage:
            userinfo.locale === Language.FRENCH
              ? Language.FRENCH
              : Language.ENGLISH,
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
      });
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      await this.emailService
        .sendInternalServerErrorNotification({
          body: undefined,
          method: '',
          stack: '',
          timestamp: new Date().toISOString(),
          url: '',
          user: { email: '', id: 0, name: '' },
          message: `an error occured while creating or login user with openIdConnect protocol with OIDC_CLIENT_ID : ${process.env.OIDC_CLIENT_ID}, redirectUri : ${redirectUri}
, error : ${error}`,
        })
        .catch((mailError) =>
          this.logger.error(mailError.message, mailError.stack),
        );
      throw new UnauthorizedException('OpenID Connect login failed');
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
