import type { IStatusStore } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { signInAttemptRules } from '../constants/sign-in-attempt-rules.constant.js';
import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IReturnedSignIn } from '../interfaces/i-returned-sign-in.js';
import type { ISignInAttemptRow } from '../interfaces/i-sign-in-attempt-row.js';
import type { IStartedSignIn } from '../interfaces/i-started-sign-in.js';
import type { ISecretSource } from '../ports/secret-source.port.js';
import { toCookiePattern } from './cookie-pattern.function.js';
import { hashText } from './hash-text.function.js';
import { resolveReturnPath } from './return-path.function.js';

/** Our cookie in the header `Cookie`. Anything that cannot be a secret of ours is not even looked up. */
const cookiePattern = toCookiePattern(signInAttemptRules.cookieName, String.raw`[\w-]{43}`);

/** @returns the secret of the browser; `undefined` for one that started no sign-in lately. */
function readBrowserSecret(request: Request): string | undefined {
  return cookiePattern.exec(request.headers.get('Cookie') ?? '')?.[1];
}

/** `Lax` and not `Strict`: the way back from the provider is a visit from another site, and must bring the cookie. */
const cookieRules = 'Path=/; Secure; HttpOnly; SameSite=Lax';

/**
 * Keeps the started sign-ins (F50, design part 2 §9.2): each good for one answer, in the browser that started it, for ten
 * minutes.
 *
 * @remarks
 * Without the browser's part, a stranger could start a sign-in, stop before its last step and send somebody the address of
 * that step: they would be signed in as the stranger, or would add the stranger's account to their own.
 */
export class SignInAttemptService {
  /**
   * @param store - where the attempts are.
   * @param secrets - makes the state, the nonce, the PKCE verifier and the browser's secret.
   * @param clock - the only source of now.
   * @param adminUrl - `adminUrl` of `status.yml`. The request's own `Host` is never used: the caller writes it.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly secrets: ISecretSource,
    private readonly clock: IClock,
    private readonly adminUrl: string,
  ) {}

  /**
   * Starts a sign-in at a provider.
   *
   * @param request - the request of the browser. It keeps the secret it has, so that a sign-in in another tab goes on working.
   * @param methodName - the `name` of the sign-in method.
   * @param memberId - who adds a way to sign in, as their session says; `null` for a plain sign-in.
   * @param returnPath - the page to go on to, as `resolveReturnPath` gave it; `null` for Home.
   * @returns the attempt, already kept, and the cookie the answer must set.
   */
  async start(
    request: Request,
    methodName: string,
    memberId: string | null,
    returnPath: string | null = null,
  ): Promise<IStartedSignIn> {
    const browserSecret = readBrowserSecret(request) ?? this.secrets.createSecret();
    const [token, codeVerifier, nonce] = [
      this.secrets.createSecret(),
      this.secrets.createSecret(),
      this.secrets.createSecret(),
    ];
    const nowMs = this.clock.now().getTime();
    const expiresAtMs = nowMs + signInAttemptRules.lifetimeMs;
    const hashes = [await hashText(token), await hashText(browserSecret)];
    await this.store.outsideWrites.write([
      { sql: 'DELETE FROM signInAttempt WHERE expiresAt <= ?1', values: [nowMs] },
      {
        sql: `INSERT INTO signInAttempt (tokenHash, browserHash, method, memberId, codeVerifier, nonce, expiresAt, returnTo)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`,
        values: [...hashes, methodName, memberId, codeVerifier, nonce, expiresAtMs, returnPath],
      },
    ]);
    const returnAddress = this.buildReturnAddress(methodName);
    return {
      attempt: { token, codeVerifier, nonce, returnAddress, emailAddress: null },
      cookie: `${signInAttemptRules.cookieName}=${browserSecret}; ${cookieRules}; Max-Age=${String(signInAttemptRules.lifetimeMs / 1000)}`,
    };
  }

  /**
   * Takes the attempt that a person came back with, and uses it up, whatever comes of it.
   *
   * @param request - the request to the return address, with the provider's `state` in its query.
   * @param methodName - the `name` of the sign-in method whose return address it is.
   * @returns the attempt.
   * @throws {SignInRefusedException} `attemptOver` when it is unknown, used, too old, of another method or of another
   *   browser. The answer is the same for all of them.
   */
  async take(request: Request, methodName: string): Promise<IReturnedSignIn> {
    const [token, ...otherTokens] = new URL(request.url).searchParams.getAll('state');
    const browserSecret = readBrowserSecret(request);
    if (token === undefined || otherTokens.length > 0 || browserSecret === undefined) {
      throw new SignInRefusedException(SignInRefusal.attemptOver);
    }
    const tokenHash = await hashText(token);
    // The update is the check, so that of two answers at the same moment only one finds the attempt unused.
    const [usedAttempts] = await this.store.outsideWrites.write([
      {
        sql: `UPDATE signInAttempt SET usedAt = ?1
          WHERE tokenHash = ?2 AND browserHash = ?3 AND method = ?4 AND usedAt IS NULL AND expiresAt > ?1`,
        values: [this.clock.now().getTime(), tokenHash, await hashText(browserSecret), methodName],
      },
    ]);
    const [row] = await this.store.reader.readAll<ISignInAttemptRow>({
      sql: 'SELECT codeVerifier, nonce, memberId, returnTo FROM signInAttempt WHERE tokenHash = ?1',
      values: [tokenHash],
    });
    if (usedAttempts !== 1 || row === undefined) {
      throw new SignInRefusedException(SignInRefusal.attemptOver);
    }
    const { memberId, returnTo, ...secrets } = row;
    const returnAddress = this.buildReturnAddress(methodName);
    const attempt = { ...secrets, token, returnAddress, emailAddress: null };
    return { attempt, memberId, returnPath: resolveReturnPath(returnTo) };
  }

  /** @returns the one address the provider may send people back to; it must be registered there exactly. */
  private buildReturnAddress(methodName: string): string {
    return new URL(`/sign-in/${methodName}/return`, this.adminUrl).href;
  }
}
