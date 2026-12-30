import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { exportJWK, generateKeyPair, type GenerateKeyPairResult, SignJWT } from 'jose';
import type { CustomFetch } from 'openid-client';

/** The app that the fake issuer knows. */
export const testClient = { id: 'status-admin', secret: 'a secret of the test' } as const;

/** How a test makes the issuer lie or fail. */
export interface IFakeIssuerFaults {
  /** Claims over the true ones; `undefined` takes one away. */
  claims?: Record<string, string | number | boolean | readonly string[] | undefined>;
  /** The issuer that the provider's description names. */
  describedIssuer?: string;
  /** Signs with a key that the issuer does not publish. */
  hasStrangeKey?: boolean;
  /** Says that the token has no signature, as an attacker would. */
  hasNoSignature?: boolean;
  /** Every call fails, as with no network. */
  isDown?: boolean;
  /** Every call is taken and never answered. */
  isSilent?: boolean;
  /** Every answer has this status and a page instead of JSON, as from a proxy with a fault. */
  brokenStatus?: number;
  /** How many characters too many the description has. */
  paddingLength?: number;
  /** Refuses the app with a 401 and `WWW-Authenticate`, as the standard has it for a secret in the header. */
  hasChallenge?: boolean;
  /** Gives an access token and no ID token. */
  hasNoIdToken?: boolean;
  /** Takes the app's secret in the header only. */
  isSecretInHeader?: boolean;
}

/** The two pairs of keys of the issuer. */
interface IIssuerKeys {
  /** The pair whose public half it publishes. */
  own: GenerateKeyPairResult;
  /** A pair that nobody knows. */
  strange: GenerateKeyPairResult;
}

/** @returns the SHA-256 of a text as base64url, the challenge of a PKCE verifier. */
function toChallenge(text: string): string {
  return createHash('sha256').update(text).digest('base64url');
}

async function readForm(request: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function sendJson(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(JSON.stringify(body));
}

/** @returns whether the exchange is of whoever was sent off with the query: the same address and PKCE verifier. */
function isCodeForSender(query: URLSearchParams, form: URLSearchParams): boolean {
  return (
    query.get('redirect_uri') === form.get('redirect_uri') &&
    query.get('code_challenge_method') === 'S256' &&
    query.get('code_challenge') === toChallenge(form.get('code_verifier') ?? '')
  );
}

/** @returns the app's id and secret, from the header or from the form. */
function readClient(request: IncomingMessage, form: URLSearchParams): string {
  const [scheme, credentials = ''] = (request.headers.authorization ?? '').split(' ');
  if (scheme !== 'Basic') {
    return `${form.get('client_id') ?? ''}:${form.get('client_secret') ?? ''}`;
  }
  const encoded = Buffer.from(credentials, 'base64').toString('utf8');
  return decodeURIComponent(encoded.replaceAll('+', '%20'));
}

/**
 * An OpenID Connect provider on this machine, with real keys and signatures and the strictness of a real one: a code works
 * once, for the return address, the app and the PKCE verifier it was given for.
 *
 * @remarks
 * It answers under any issuer address, Google's own included: {@link fetch} sends the calls to it, and lets no call out to
 * any other host.
 */
export class FakeIssuer {
  /** What it does wrong. */
  faults: IFakeIssuerFaults = {};

  /** The paths it was asked for. */
  readonly calls: string[] = [];

  /** The codes that were not used yet, each with the query of the authorization address it was given for. */
  private readonly codes = new Map<string, URLSearchParams>();

  private constructor(
    private readonly issuer: string,
    private readonly server: Server,
    private readonly keys: IIssuerKeys,
  ) {}

  /**
   * Starts one.
   *
   * @param issuer - the issuer address it plays, without a slash at the end.
   * @returns the issuer; close it after the test.
   */
  static async open(issuer: string): Promise<FakeIssuer> {
    const keys = { own: await generateKeyPair('RS256'), strange: await generateKeyPair('RS256') };
    const server = createServer();
    const fake = new FakeIssuer(issuer, server, keys);
    server.on('request', (request: IncomingMessage, response: ServerResponse) => {
      fake.answer(request, response).catch((error: unknown) => {
        sendJson(response, 500, { error: String(error) });
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    return fake;
  }

  /** Stops it. */
  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => {
      this.server.close(resolve);
    });
  }

  /** The `fetch` of a sign-in method under test: the issuer's host is this machine, and there is no other. */
  readonly fetch: CustomFetch = async (address, options) => {
    const { origin, pathname, search } = new URL(address);
    if (this.faults.isDown === true || origin !== new URL(this.issuer).origin) {
      throw new TypeError('fetch failed');
    }
    const { port } = this.server.address() as AddressInfo;
    const { body = null, ...rest } = options;
    return fetch(`http://127.0.0.1:${String(port)}${pathname}${search}`, { ...rest, body });
  };

  /**
   * Plays the person who says yes at the provider.
   *
   * @param address - where the admin sent the browser.
   * @returns where the provider sends it back to.
   */
  authorize(address: string): string {
    const query = new URL(address).searchParams;
    const code = randomBytes(16).toString('hex');
    this.codes.set(code, query);
    const back = new URL(query.get('redirect_uri') ?? '');
    back.searchParams.set('code', code);
    back.searchParams.set('state', query.get('state') ?? '');
    return back.href;
  }

  private async answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = request.url ?? '';
    this.calls.push(path);
    const { isSilent, brokenStatus } = this.faults;
    if (isSilent === true) return;
    if (brokenStatus !== undefined) {
      response.writeHead(brokenStatus, { 'Content-Type': 'text/html' }).end('<h1>Sorry</h1>');
      return;
    }
    if (path.endsWith('/.well-known/openid-configuration')) {
      sendJson(response, 200, this.describe());
    } else if (path.endsWith('/keys')) {
      const key = await exportJWK(this.keys.own.publicKey);
      sendJson(response, 200, { keys: [{ ...key, kid: 'own', use: 'sig', alg: 'RS256' }] });
    } else {
      await this.exchangeCode(request, response);
    }
  }

  private describe(): object {
    const isInHeader = this.faults.isSecretInHeader === true;
    return {
      issuer: this.faults.describedIssuer ?? this.issuer,
      authorization_endpoint: `${this.issuer}/authorize`,
      token_endpoint: `${this.issuer}/token`,
      jwks_uri: `${this.issuer}/keys`,
      padding: 'x'.repeat(this.faults.paddingLength ?? 0),
      response_types_supported: ['code'],
      subject_types_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      token_endpoint_auth_methods_supported: [
        isInHeader ? 'client_secret_basic' : 'client_secret_post',
      ],
    };
  }

  private isOurApp(request: IncomingMessage, form: URLSearchParams): boolean {
    const isInHeader = request.headers.authorization !== undefined;
    return (
      readClient(request, form) === `${testClient.id}:${testClient.secret}` &&
      isInHeader === (this.faults.isSecretInHeader === true)
    );
  }

  private refuseApp(response: ServerResponse): void {
    if (this.faults.hasChallenge === true) {
      response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="apps"' }).end();
    } else {
      sendJson(response, 400, { error: 'invalid_client' });
    }
  }

  private async exchangeCode(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const form = await readForm(request);
    if (!this.isOurApp(request, form)) {
      this.refuseApp(response);
      return;
    }
    const code = form.get('code') ?? '';
    const query = this.codes.get(code) ?? new URLSearchParams();
    this.codes.delete(code);
    if (!isCodeForSender(query, form)) {
      sendJson(response, 400, { error: 'invalid_grant' });
      return;
    }
    const idToken = await this.signToken(query.get('nonce') ?? '');
    sendJson(response, 200, {
      access_token: 'unused',
      token_type: 'Bearer',
      ...(this.faults.hasNoIdToken === true ? {} : { id_token: idToken }),
    });
  }

  private async signToken(nonce: string): Promise<string> {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const claims = {
      iss: this.issuer,
      aud: testClient.id,
      sub: 'subject-1',
      iat: nowSeconds,
      exp: nowSeconds + 300,
      nonce,
      ...this.faults.claims,
    };
    const { privateKey } = this.faults.hasStrangeKey === true ? this.keys.strange : this.keys.own;
    // Through JSON, which leaves out what a test took away.
    const token = await new SignJWT(JSON.parse(JSON.stringify(claims)) as typeof claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'own' })
      .sign(privateKey);
    const plainHeader = Buffer.from('{"alg":"none"}').toString('base64url');
    return this.faults.hasNoSignature === true
      ? `${plainHeader}.${token.split('.')[1] ?? ''}.`
      : token;
  }
}
