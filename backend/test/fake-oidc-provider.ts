import { createServer, IncomingMessage, Server, ServerResponse } from 'http';
import { AddressInfo } from 'net';
import { generateKeyPairSync, KeyObject, sign } from 'crypto';

/**
 * Minimal OpenID provider on 127.0.0.1 (discovery, JWKS, token and userinfo
 * endpoints) for tests. The real openid-client runs against it, so state,
 * nonce, issuer, PKCE and ID token checks are the library's own.
 */
export class FakeOidcProvider {
  readonly server: Server;
  issuer = '';
  clientId = 'mmu';
  discoveryCalls = 0;
  tokenRequests: URLSearchParams[] = [];
  /** `Authorization` header of each token request. */
  tokenAuthorizations: (string | undefined)[] = [];
  /** Announced `token_endpoint_auth_methods_supported`. */
  tokenAuthMethods: string[] | undefined;
  /** When set, discovery answers 503. */
  discoveryDown = false;
  /** Nonce put in the next ID tokens; tests set it from the login request. */
  idTokenNonce: string | undefined;
  /** Extra ID token claims (e.g. email_verified). */
  idTokenClaims: Record<string, unknown> = {};
  tokenError: string | null = null;
  userinfo: Record<string, unknown> = {
    sub: 'user-1',
    email: 'jane@example.org',
    email_verified: true,
    name: 'Jane',
  };
  private readonly privateKey: KeyObject;
  private readonly jwk: Record<string, unknown>;

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
    });
    this.privateKey = privateKey;
    this.jwk = {
      ...(publicKey.export({ format: 'jwk' }) as object),
      kid: 'k1',
      use: 'sig',
      alg: 'RS256',
    };
    this.server = createServer((req, res) => this.handle(req, res));
  }

  async start() {
    await new Promise<void>((resolve) =>
      this.server.listen(0, '127.0.0.1', resolve),
    );
    const { port } = this.server.address() as AddressInfo;
    this.issuer = `http://127.0.0.1:${port}/realms/test`;
  }

  stop() {
    return new Promise((resolve) => this.server.close(resolve));
  }

  reset() {
    this.discoveryCalls = 0;
    this.tokenRequests = [];
    this.tokenAuthorizations = [];
    this.tokenAuthMethods = undefined;
    this.discoveryDown = false;
    this.idTokenNonce = undefined;
    this.idTokenClaims = {};
    this.tokenError = null;
    this.userinfo = {
      sub: 'user-1',
      email: 'jane@example.org',
      email_verified: true,
      name: 'Jane',
    };
  }

  private json(res: ServerResponse, status: number, body: unknown) {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  private idToken() {
    const now = Math.floor(Date.now() / 1000);
    const enc = (o: unknown) =>
      Buffer.from(JSON.stringify(o)).toString('base64url');
    const input = `${enc({ alg: 'RS256', typ: 'JWT', kid: 'k1' })}.${enc({
      iss: this.issuer,
      sub: this.userinfo.sub,
      aud: this.clientId,
      iat: now,
      exp: now + 300,
      ...(this.idTokenNonce !== undefined && { nonce: this.idTokenNonce }),
      ...this.idTokenClaims,
    })}`;
    const signature = sign('RSA-SHA256', Buffer.from(input), this.privateKey);
    return `${input}.${signature.toString('base64url')}`;
  }

  private handle(req: IncomingMessage, res: ServerResponse) {
    const path = req.url!.replace(/^\/realms\/test/, '');
    if (path === '/.well-known/openid-configuration') {
      this.discoveryCalls++;
      if (this.discoveryDown) return this.json(res, 503, {});
      return this.json(res, 200, {
        issuer: this.issuer,
        authorization_endpoint: `${this.issuer}/auth`,
        token_endpoint: `${this.issuer}/token`,
        userinfo_endpoint: `${this.issuer}/userinfo`,
        jwks_uri: `${this.issuer}/certs`,
        authorization_response_iss_parameter_supported: true,
        id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: this.tokenAuthMethods,
      });
    }
    if (path === '/certs') return this.json(res, 200, { keys: [this.jwk] });
    if (path === '/userinfo') return this.json(res, 200, this.userinfo);
    if (path === '/token') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        this.tokenRequests.push(new URLSearchParams(raw));
        this.tokenAuthorizations.push(req.headers.authorization);
        if (this.tokenError) {
          return this.json(res, 400, { error: this.tokenError });
        }
        this.json(res, 200, {
          access_token: 'idp-access-token',
          id_token: this.idToken(),
          token_type: 'Bearer',
          expires_in: 300,
        });
      });
      return;
    }
    this.json(res, 404, {});
  }
}
