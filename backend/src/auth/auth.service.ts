import { ErrorCode } from '../utils/error.code';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Optional,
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
import { allowedOidcRedirectUris, defaultOidcRedirectUri } from './utils';
import { assertPasswordPolicy } from './password-policy';
import { Language, RESET_PASSWORD_LINK_MINUTES } from '../utils/email/utils';
import { LinkUserGroupService } from '../LinkModules/link-user-group/link-user-group.service';
import {
  authorizationCodeGrant,
  AuthorizationResponseError,
  buildAuthorizationUrl,
  calculatePKCECodeChallenge,
  ClientError,
  Configuration,
  fetchUserInfo,
  IDToken,
  randomNonce,
  randomPKCECodeVerifier,
  randomState,
  ResponseBodyError,
  UserInfoResponse,
  WWWAuthenticateChallengeError,
} from 'openid-client';
import { discoverOidcClient } from './oidc-client';
import { OIDC_LOGIN_REQUIRED, OidcLoginChecks } from './oidc-login-cookie';
import { User } from '../BaseEntities/users/entities/user.entity';
import { SettingsService } from '../BaseEntities/setting/setting.service';
import { SettingKeys } from '../BaseEntities/setting/utils.setting';
import { PlansService } from '../plans/plans.service';
import { SubscriptionCheckService } from '../subscription-check/subscription-check.service';
import {
  LoginClient,
  LoginHistoryService,
} from '../login-history/login-history.service';
import { LoginMethod } from '../login-history/entities/login-event.entity';
import { adminUserNotification } from '../utils/email/templates/adminNotification';

/** Authorization response parameters forwarded by the frontend callback page. */
export interface OidcCallbackParams {
  code: string;
  state?: string;
  iss?: string;
  redirectUri?: string;
}

export const OIDC_LOGIN_SCOPE = 'openid email profile';

/** 401 answered when the frontend should start a new login from MMU. */
function oidcLoginRequired(message: string): UnauthorizedException {
  return new UnauthorizedException({
    statusCode: 401,
    message,
    error: OIDC_LOGIN_REQUIRED,
  });
}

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

/** A suspended account may not log in (403, code ACCOUNT_SUSPENDED). */
const assertNotSuspended = (user: { suspendedAt?: Date | null }) => {
  if (user.suspendedAt) {
    throw new ForbiddenException({
      message: 'This account is suspended',
      code: ErrorCode.ACCOUNT_SUSPENDED,
    });
  }
};

@Injectable()
export class AuthService {
  private readonly logger = new CustomLogger();
  private oidcClientCache: {
    url: string;
    client: Promise<Configuration>;
  } | null = null;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly emailService: EmailServerService,
    private readonly impersonationService: ImpersonationService,
    private readonly linkUserGroupService: LinkUserGroupService,
    private readonly settingsService: SettingsService,
    private readonly subscriptionCheck: SubscriptionCheckService,
    private readonly plans: PlansService,
    // Optional so that tests can build the service without it.
    @Optional()
    private readonly loginHistory?: LoginHistoryService,
  ) {}

  async signIn(
    mail: string,
    pass: string,
    isImpersonate: string,
    client?: LoginClient,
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

      const user = await this.usersService.findOneByMailWithSecrets(mail);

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
      // After the password check: a wrong password says nothing about it.
      assertNotSuspended(user);
      const subscriptionClaims = await this.subscriptionCheck.checkLogin(
        user.mail,
        user._isAdmin,
      );
      await this.usersService.recordLogin(user.id);
      await this.loginHistory?.record(user.id, LoginMethod.PASSWORD, client);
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
        await this.emailService.sendMail({
          to: process.env.ADMIN_MAIL,
          ...adminUserNotification('login', user),
        });
      }
      return {
        access_token: await this.jwtService.signAsync(payload),
      };
    } catch (error) {
      const logger = new CustomLogger();
      logger.debug('Error on auth/login ' + error.message);
      if (
        error instanceof HttpException ||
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
      expiresIn: `${RESET_PASSWORD_LINK_MINUTES * 60}s`,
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
      if (typeof token !== 'string' || typeof password !== 'string') {
        throw new BadRequestException('token and password are required');
      }
      // Length rules first, so a bad password is reported before the token
      // is checked; the "differs from the email" rule needs the token.
      assertPasswordPolicy(password);
      const decodeData = await this.decodeConfirmationToken(token);
      assertPasswordPolicy(password, decodeData.mail);

      const user = await this.usersService.findOneByMailWithSecrets(
        decodeData.mail,
      );
      // Same answer for an unknown user and a reused or replaced token, so
      // the reset endpoint cannot be used to probe accounts.
      if (!user || !user.resetToken || token !== user.resetToken) {
        throw new BadRequestException('Bad confirmation token');
      }

      const salt = await bcrypt.genSalt();
      const hashedPassword = await bcrypt.hash(password, salt);
      await this.usersService.updateUser(user.id, {
        password: hashedPassword,
        resetToken: null,
      });
    } catch (error) {
      // Client errors (bad token, short password) keep their 4xx status:
      // turned into 500s they were mailed to the admin with the request body.
      if (error instanceof HttpException) {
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
        // Shown on the settings page (alert, "member since").
        isEmailConfirmed: Boolean(user.isEmailConfirmed),
        createdAt: user.createdAt,
        // Null: this instance has no plans. The assistant reads it too.
        plan: await this.plans.planForProfile(user),
      };
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      this.logger.error(error.message, error.stack);
      if (error instanceof HttpException) {
        throw error;
      }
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
   * Discovers the provider once per issuer URL. A failed discovery is not
   * cached, so the next login tries again.
   */
  private oidcClient(): Promise<Configuration> {
    const url = process.env.OIDC_ISSUER;
    if (this.oidcClientCache?.url !== url) {
      const client = discoverOidcClient(url).catch((error) => {
        if (this.oidcClientCache?.client === client) {
          this.oidcClientCache = null;
        }
        throw error;
      });
      this.oidcClientCache = { url, client };
    }
    return this.oidcClientCache.client;
  }

  /**
   * Starts an OIDC login: authorization code flow with PKCE (S256), `state`
   * and `nonce`. The returned checks must stay in the browser (httpOnly
   * cookie) until the code exchange.
   *
   * - 404 when OIDC login is disabled or not configured.
   * - 400 when `redirectUri` is given and not in `allowedOidcRedirectUris()`.
   */
  async buildOidcLoginRequest(
    redirectUri?: string,
  ): Promise<{ url: string; checks: OidcLoginChecks }> {
    if (!(await this.isOidcEnabled())) {
      throw new NotFoundException();
    }
    const allowed = allowedOidcRedirectUris();
    const redirect_uri = redirectUri || defaultOidcRedirectUri();
    if (!redirect_uri || !allowed.includes(redirect_uri)) {
      throw new BadRequestException('redirect_uri is not allowed');
    }
    const client = await this.oidcClient();
    const checks: OidcLoginChecks = {
      state: randomState(),
      nonce: randomNonce(),
      code_verifier: randomPKCECodeVerifier(),
      redirect_uri,
    };
    const url = buildAuthorizationUrl(client, {
      scope: OIDC_LOGIN_SCOPE,
      redirect_uri,
      response_type: 'code',
      state: checks.state,
      nonce: checks.nonce,
      code_challenge: await calculatePKCECodeChallenge(checks.code_verifier),
      code_challenge_method: 'S256',
    });
    return { url: url.href, checks };
  }

  /**
   * Exchanges an OIDC authorization code for an MMU access token.
   *
   * `checks` are the values stored in the login cookie by
   * `buildOidcLoginRequest`; the code is exchanged with the redirect URI and
   * PKCE verifier of that login, after openid-client checked `state` and
   * `iss`, and the ID token's signature and `nonce`.
   *
   * - 404 when OIDC login is disabled or not configured.
   * - 400 when `redirectUri` is given and is not one of
   *   `allowedOidcRedirectUris()`.
   * - 401 `login_required` when no login was started from this browser (no
   *   cookie: e.g. a login started by the authorization app), when the
   *   state, issuer or nonce do not match, or when the provider refuses the
   *   code. The frontend then starts a new login once.
   * - 401 when the provider returns no email.
   * - 403 when the email matches an existing password account but the
   *   provider does not say the email is verified (`email_verified`).
   *   Accounts created by OIDC login, and new accounts, are not affected.
   */
  async exchangeOidcCode(
    response: OidcCallbackParams,
    checks: OidcLoginChecks | null,
    loginClient?: LoginClient,
  ): Promise<string> {
    if (!(await this.isOidcEnabled())) {
      throw new NotFoundException();
    }
    const { code, state, iss, redirectUri } = response ?? ({} as never);
    if (typeof code !== 'string' || code.length === 0) {
      throw new BadRequestException('code is required');
    }
    if (
      redirectUri !== undefined &&
      (typeof redirectUri !== 'string' ||
        !allowedOidcRedirectUris().includes(redirectUri))
    ) {
      throw new BadRequestException('redirectUri is not allowed');
    }
    if (!checks) {
      // No login started by MMU in this browser (expired, cookies blocked, or
      // a login started elsewhere): the code is not used.
      throw oidcLoginRequired('No pending login. Please log in again.');
    }

    try {
      const client = await this.oidcClient();

      let idTokenClaims: IDToken;
      let userinfo: UserInfoResponse;
      try {
        // The response as the provider sent it to the callback page.
        const callbackUrl = new URL(checks.redirect_uri);
        callbackUrl.searchParams.set('code', code);
        if (typeof state === 'string') {
          callbackUrl.searchParams.set('state', state);
        }
        // Keycloak sends `iss` (RFC 9207) and advertises it, and then
        // openid-client requires it. Fall back to the discovered issuer
        // when the callback page did not forward it.
        callbackUrl.searchParams.set(
          'iss',
          typeof iss === 'string' ? iss : client.serverMetadata().issuer,
        );
        const tokens = await authorizationCodeGrant(client, callbackUrl, {
          expectedState: checks.state,
          expectedNonce: checks.nonce,
          pkceCodeVerifier: checks.code_verifier,
          idTokenExpected: true,
        });
        idTokenClaims = tokens.claims()!;
        userinfo = await fetchUserInfo(
          client,
          tokens.access_token,
          idTokenClaims.sub,
        );
      } catch (error) {
        if (
          error instanceof ClientError ||
          error instanceof AuthorizationResponseError ||
          error instanceof ResponseBodyError ||
          error instanceof WWWAuthenticateChallengeError
        ) {
          this.logger.warn(`OIDC code exchange refused: ${error.message}`);
          throw oidcLoginRequired(
            'OpenID Connect login could not be verified. Please log in again.',
          );
        }
        throw error;
      }

      if (typeof userinfo.email !== 'string' || !userinfo.email) {
        throw new UnauthorizedException('The identity provider sent no email');
      }
      const emailVerified =
        (userinfo.email_verified ?? idTokenClaims.email_verified) === true;

      let user = await this.usersService.findOneByMail(userinfo.email);
      if (user && !emailVerified && !(await this.isOidcCreatedAccount(user))) {
        this.logger.warn(
          `OIDC login refused for existing account ${user.id}: email not verified by the provider`,
        );
        throw new ForbiddenException(
          'Your email address is not verified by the identity provider',
        );
      }
      if (user) assertNotSuspended(user);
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
          oidcCreation: true,
        });
      }
      await this.usersService.recordLogin(user.id);
      await this.loginHistory?.record(user.id, LoginMethod.OIDC, loginClient);
      const BUSINESS_ALERT_ACTIVATED = await this.settingsService.get(
        SettingKeys.BUSINESS_ALERT_ACTIVATED,
      );

      if (BUSINESS_ALERT_ACTIVATED == 'true') {
        await this.emailService.sendMail({
          to: process.env.ADMIN_MAIL,
          ...adminUserNotification('oidcLogin', user),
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
      if (
        error instanceof HttpException ||
        SubscriptionCheckService.isSubscriptionError(error)
      ) {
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
          message: `an error occured while creating or login user with openIdConnect protocol with OIDC_CLIENT_ID : ${process.env.OIDC_CLIENT_ID}, redirectUri : ${checks.redirect_uri}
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
