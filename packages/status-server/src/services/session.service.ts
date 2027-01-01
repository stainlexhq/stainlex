import type { IStatusStatement, IStatusStore } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { restoredSignInWords } from '../constants/refusal-words.constant.js';
import { isPageRestoredSql } from '../constants/restored-page.constant.js';
import { sessionRules } from '../constants/session-rules.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import type { ISession } from '../interfaces/i-session.js';
import type { ISessionRow } from '../interfaces/i-session-row.js';
import type { ISecretSource } from '../ports/secret-source.port.js';
import { toCookiePattern } from './cookie-pattern.function.js';
import { hashText } from './hash-text.function.js';
import type { KnownBrowserService } from './known-browser.service.js';

/** Our cookie in the header `Cookie`. Anything that cannot be a secret of ours is not even looked up. */
const cookiePattern = toCookiePattern(sessionRules.cookieName, String.raw`[\w-]{43}`);

/** Who may come in: while a restored page waits for an owner, only owners (F50, design part 3 §16.2). */
const mayComeInSql = `disabledAt IS NULL AND (role = 'owner' OR NOT ${isPageRestoredSql})`;

/** `Lax` and not `Strict`, so that the link in an alert opens signed in. */
const cookieRules = 'Path=/; Secure; HttpOnly; SameSite=Lax';

/**
 * Makes, reads and ends the sessions of the admin (F50, design part 2 §9.3 and part 3 §15).
 *
 * @remarks
 * Only the browser has the secret of a session; the database has its hash. Every request reads the session and its person
 * again, so an ended session, a new role and a disabled person count from the next request on, on every server.
 *
 * Sessions are not content of the page: nothing here touches its revision or the change log.
 */
export class SessionService {
  /**
   * @param store - where the sessions are.
   * @param secrets - makes the secrets.
   * @param clock - the only source of now.
   * @param knownBrowsers - remembers in which browsers somebody has signed in.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly secrets: ISecretSource,
    private readonly clock: IClock,
    private readonly knownBrowsers: KnownBrowserService,
  ) {}

  /**
   * Starts a session. Every way to sign in ends here, and nothing else makes a session: call it once the method has proved
   * who the person is, also when they were signed in already.
   *
   * @param request - the request that ends the sign-in. The session its browser had is over, whoever's it was.
   * @param memberId - the person, `member.id`.
   * @param method - how they signed in, such as `google`: the name of the `ISignInMethod`.
   * @returns the values of the headers `Set-Cookie` for the answer, that of the session first. It holds the secret: it goes nowhere
   *   else.
   * @throws {RequestRefusedException} 403 when there is no such person, or they are disabled, or they are no owner and a
   *   restored page waits for one.
   */
  async startSession(
    request: Request,
    memberId: string,
    method: string,
  ): Promise<readonly string[]> {
    const token = this.secrets.createSecret();
    const nowMs = this.clock.now().getTime();
    const [startedSessions] = await this.store.outsideWrites.write([
      {
        sql: `INSERT INTO session (tokenHash, memberId, method, createdAt, freshAt, expiresAt, formToken)
          SELECT ?1, id, ?2, ?3, ?3, ?4, ?5 FROM member WHERE id = ?6 AND ${mayComeInSql}`,
        values: [
          await hashText(token),
          method,
          nowMs,
          nowMs + sessionRules.lifetimeMs,
          this.secrets.createSecret(),
          memberId,
        ],
      },
      {
        sql: `UPDATE member SET lastSignInAt = ?1 WHERE id = ?2 AND ${mayComeInSql}`,
        values: [nowMs, memberId],
      },
      {
        sql: 'DELETE FROM session WHERE tokenHash = ?1',
        values: [await this.readTokenHash(request)],
      },
    ]);
    if (startedSessions !== 1) {
      throw await this.explainRefusal(memberId);
    }
    return [
      this.buildCookie(token, sessionRules.lifetimeMs / 1000),
      ...(await this.knownBrowsers.buildCookies(memberId)),
    ];
  }

  /** @returns the refusal of somebody who may not come in, which says so when it is only until an owner has looked. */
  private async explainRefusal(memberId: string): Promise<RequestRefusedException> {
    const known = await this.store.reader.readAll({
      sql: 'SELECT 1 FROM member WHERE id = ?1 AND disabledAt IS NULL',
      values: [memberId],
    });
    return known.length === 0
      ? new RequestRefusedException(403)
      : new RequestRefusedException(403, new Map(), restoredSignInWords);
  }

  /**
   * Finds the session a request came with.
   *
   * @param request - the request.
   * @returns the session; `null` when there is none, it is over, or its person is disabled.
   * @remarks
   * A clock that ran fast and was set back leaves times in the future. A session that would then last longer than one that
   * starts now is refused, and a sign-in more than an hour ahead is no more recent than one an hour ago.
   */
  async readSession(request: Request): Promise<ISession | null> {
    const tokenHash = await this.readTokenHash(request);
    if (tokenHash === null) {
      return null;
    }
    const nowMs = this.clock.now().getTime();
    const [row] = await this.store.reader.readAll<ISessionRow>({
      sql: `SELECT member.id, member.name, member.role, session.formToken, session.freshAt
        FROM session JOIN member ON member.id = session.memberId
        WHERE session.tokenHash = ?1 AND session.expiresAt > ?2 AND session.expiresAt <= ?3
          AND ${mayComeInSql}`,
      values: [tokenHash, nowMs, nowMs + sessionRules.lifetimeMs + sessionRules.clockToleranceMs],
    });
    if (row === undefined) {
      return null;
    }
    const { freshAt, ...member } = row;
    const hasRecentSignIn = Math.abs(nowMs - freshAt) < sessionRules.recentSignInMs;
    return { tokenHash, member: { ...member, hasRecentSignIn } };
  }

  /**
   * Ends the session a request came with, for signing out.
   *
   * @param request - the request.
   * @returns the value of the header `Set-Cookie` that takes the cookie away.
   */
  async endSession(request: Request): Promise<string> {
    await this.store.outsideWrites.write([
      {
        sql: 'DELETE FROM session WHERE tokenHash = ?1',
        values: [await this.readTokenHash(request)],
      },
    ]);
    return this.buildCookie('', 0);
  }

  /**
   * Ends every session of one person at once, on all their devices, for an owner who says so.
   *
   * @param memberId - the person, `member.id`.
   * @remarks
   * It does not ask who calls: its route has the role owner and needs a recent sign-in.
   */
  async endMemberSessions(memberId: string): Promise<void> {
    await this.store.outsideWrites.write([this.buildMemberSessionsEnd(memberId)]);
  }

  /**
   * Builds what {@link endMemberSessions} runs, for the batch of another change to the person, such as disabling them: then
   * both happen, or neither.
   *
   * @param memberId - the person, `member.id`.
   * @returns the statement, for `outsideWrites`.
   */
  buildMemberSessionsEnd(memberId: string): IStatusStatement {
    return { sql: 'DELETE FROM session WHERE memberId = ?1', values: [memberId] };
  }

  /** @returns the hash of the secret in the request's cookie; `null` without one, which equals no row. */
  private async readTokenHash(request: Request): Promise<string | null> {
    const token = cookiePattern.exec(request.headers.get('Cookie') ?? '')?.[1];
    return token === undefined ? null : hashText(token);
  }

  private buildCookie(token: string, maxAgeSeconds: number): string {
    return `${sessionRules.cookieName}=${token}; ${cookieRules}; Max-Age=${String(maxAgeSeconds)}`;
  }
}
