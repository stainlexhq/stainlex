import { logLine } from '@stainlex/status';

import { emailLinkRules } from '../constants/email-link-rules.constant.js';
import { signInMailRate } from '../constants/request-rates.constant.js';
import { signInLinkRules } from '../constants/sign-in-link-rules.constant.js';
import { SignInMailNotSentException } from '../exceptions/sign-in-mail-not-sent.exception.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IEmailLinkParts } from '../interfaces/i-email-link-parts.js';
import type { IInvitedMemberRow } from '../interfaces/i-invited-member-row.js';
import type { ILinkHolder } from '../interfaces/i-link-holder.js';
import type { ISignInAttempt } from '../interfaces/i-sign-in-attempt.js';
import { toCookiePattern } from './cookie-pattern.function.js';
import { describeError } from './describe-failure.function.js';
import { hashText } from './hash-text.function.js';

/** Our cookie in the header `Cookie`. Anything that cannot be a secret of ours is not even looked up. */
const cookiePattern = toCookiePattern(emailLinkRules.cookieName, String.raw`[\w-]{43}`);

/** `Lax` and not `Strict`: the link is opened from a mail program, and that visit must bring the cookie. */
const cookieRules = `Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${String(emailLinkRules.lifetimeMs / 1000)}`;

/** @returns the secret of the browser; `undefined` for one that asked for no link lately. */
function readBrowserSecret(request: Request): string | undefined {
  return cookiePattern.exec(request.headers.get('Cookie') ?? '')?.[1];
}

/**
 * The sign-in links by email (F50, design part 2 §9.4): each works once, for 15 minutes, in the browser that asked.
 *
 * @remarks
 * Whoever asks learns nothing about an address. All that depends on it, the search for the person included, is done after
 * the answer, so the time of the answer does not tell either.
 */
export class EmailLinkService {
  /** @param parts - what the links work with. */
  constructor(private readonly parts: IEmailLinkParts) {}

  /**
   * Takes the wish for a link. The mail goes out after the answer, and only to somebody who may have one.
   *
   * @param request - the request of the browser that asks.
   * @param typedAddress - the email address, as it was typed.
   * @param clientAddress - the client's IP address.
   * @returns the value of the header `Set-Cookie`, the same for every address. A browser that asks again keeps its secret,
   *   so that the links it got before go on working.
   * @throws {RequestRefusedException} 429 when this client asked too often for this address, whether anybody has it or not.
   */
  async askForLink(request: Request, typedAddress: string, clientAddress: string): Promise<string> {
    const { rateLimits, secretSource, runAfterAnswer } = this.parts;
    const emailAddress = typedAddress.trim();
    await rateLimits.countAccountSignIn(emailAddress.toLowerCase(), clientAddress);
    const browserSecret = readBrowserSecret(request) ?? secretSource.createSecret();
    runAfterAnswer(() => this.sendLink(request, emailAddress, browserSecret));
    return `${emailLinkRules.cookieName}=${browserSecret}; ${cookieRules}`;
  }

  /**
   * Finds out whom a link signs in. It uses nothing up, because programs that only look at links ask too.
   *
   * @param request - the request, with the cookie of the browser.
   * @param token - the token of the address.
   * @returns the person; `null` when it is no link of ours for this browser, is used or too old, or the person is disabled.
   */
  async findHolder(request: Request, token: string): Promise<IInvitedMemberRow | null> {
    const browserSecret = readBrowserSecret(request);
    if (browserSecret === undefined) {
      return null;
    }
    const { store, clock } = this.parts;
    const [holder] = await store.reader.readAll<IInvitedMemberRow>({
      sql: `SELECT member.id, member.name, member.email
        FROM signInAttempt JOIN member ON member.id = signInAttempt.memberId
        WHERE tokenHash = ?1 AND browserHash = ?2 AND method = ?3 AND usedAt IS NULL AND expiresAt > ?4
          AND disabledAt IS NULL`,
      values: [
        await hashText(token),
        await hashText(browserSecret),
        emailLinkRules.method,
        clock.now().getTime(),
      ],
    });
    return holder ?? null;
  }

  /**
   * Uses a link up, and starts the session of its person.
   *
   * @param request - the request, with the cookie of the browser.
   * @param token - the token of the address.
   * @returns the values of the headers `Set-Cookie` of the session; `null` when the link does not work, another request was
   *   first, or the person may not sign in this way any more.
   */
  async signIn(request: Request, token: string): Promise<readonly string[] | null> {
    const holder = await this.findHolder(request, token);
    if (holder === null || !(await this.useUp(token))) {
      return null;
    }
    const { method, matches, sessions } = this.parts;
    try {
      const identity = await method.finish(this.toAttempt(token, holder.email));
      await matches.addMethod(identity, holder.id);
    } catch (error) {
      if (error instanceof SignInRefusedException) return null;
      throw error;
    }
    return sessions.startSession(request, holder.id, method.name);
  }

  /** @returns whether this request was the first to use the link. The update is the check, so only one can be. */
  private async useUp(token: string): Promise<boolean> {
    const { store, clock } = this.parts;
    const [usedLinks] = await store.outsideWrites.write([
      {
        sql: 'UPDATE signInAttempt SET usedAt = ?1 WHERE tokenHash = ?2 AND usedAt IS NULL',
        values: [clock.now().getTime(), await hashText(token)],
      },
    ]);
    return usedLinks === 1;
  }

  /** Sends a link when somebody may have one. Nobody waits for it, so what goes wrong is reported and goes no further. */
  private async sendLink(
    request: Request,
    emailAddress: string,
    browserSecret: string,
  ): Promise<void> {
    const { knownBrowsers, method, rateLimits, secretSource, reportFailure } = this.parts;
    try {
      const member = await method.findInvited(emailAddress);
      if (member === null) {
        return;
      }
      const knownBrowser = await knownBrowsers.readSecret(request, member.id);
      if (!(await rateLimits.countSignInMail(member.id, knownBrowser))) {
        await this.reportFullMailbox(member.id);
        return;
      }
      const token = secretSource.createSecret();
      await this.keepAttempt(token, browserSecret, member);
      await method.start(this.toAttempt(token, member.email));
    } catch (error) {
      reportFailure(logLine`A sign-in mail was not sent: ${this.describeFailure(error)}`);
    }
  }

  /** Tells the host, once an hour, that somebody seems to flood a mailbox. */
  private async reportFullMailbox(memberId: string): Promise<void> {
    if (await this.parts.rateLimits.countFullMailboxReport(memberId)) {
      const { maxRequests } = signInMailRate;
      this.parts.reportFailure(
        logLine`A sign-in mail was not sent: one mailbox gets ${maxRequests} an hour`,
      );
    }
  }

  private async keepAttempt(
    token: string,
    browserSecret: string,
    member: ILinkHolder,
  ): Promise<void> {
    const { store, clock } = this.parts;
    const nowMs = clock.now().getTime();
    await store.outsideWrites.write([
      { sql: 'DELETE FROM signInAttempt WHERE expiresAt <= ?1', values: [nowMs] },
      {
        sql: `INSERT INTO signInAttempt (tokenHash, browserHash, method, memberId, expiresAt)
          VALUES (?1, ?2, ?3, ?4, ?5)`,
        values: [
          await hashText(token),
          await hashText(browserSecret),
          emailLinkRules.method,
          member.id,
          nowMs + emailLinkRules.lifetimeMs,
        ],
      },
    ]);
  }

  /** @returns the attempt as the method knows it. The verifier and the nonce are for providers, so a link has none. */
  private toAttempt(token: string, emailAddress: string): ISignInAttempt {
    const returnAddress = new URL(`${signInLinkRules.pathPrefix}${token}`, this.parts.adminUrl)
      .href;
    return { token, codeVerifier: '', nonce: '', returnAddress, emailAddress };
  }

  /** @returns why no mail went out, for the log of the host. It never repeats an error's text, which can hold an address. */
  private describeFailure(error: unknown): string {
    if (error instanceof SignInMailNotSentException) {
      return error.reason;
    }
    return describeError(error);
  }
}
