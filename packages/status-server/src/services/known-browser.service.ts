import { hashWithPageKey, type IStatusReader } from '@stainlex/status';

import { knownBrowserRules } from '../constants/known-browser-rules.constant.js';
import type { ISecretSource } from '../ports/secret-source.port.js';
import { toCookiePattern } from './cookie-pattern.function.js';
import { isSameSecret } from './is-same-secret.function.js';

/** What the proofs are made with. */
interface IKeyRow {
  suppressionKey: string;
}

/** Our cookie in the header `Cookie`: the browser's own secret, and the proof for one person. */
const cookiePattern = toCookiePattern(
  knownBrowserRules.cookieName,
  String.raw`[\w-]{43}\.[\da-f]{64}`,
);

/**
 * Knows the browsers in which a person has signed in (F50, design part 2 §9.4), so that the emails which strangers ask for cannot
 * use up those of the person.
 *
 * @remarks
 * The cookie says nothing of the person: it is a random text with a hash of it and the person's id, made with the page's own key.
 * It signs nobody in, and only a sign-in that worked makes one. So nothing has to be stored.
 */
export class KnownBrowserService {
  /**
   * @param reader - reads the page's key.
   * @param secrets - makes the texts of the browsers.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly secrets: ISecretSource,
  ) {}

  /**
   * Makes the cookie of a browser in which somebody has just signed in.
   *
   * @param memberId - the person, `member.id`.
   * @returns the values of the header `Set-Cookie`: one; none before the set-up, when the page has no key yet.
   */
  async buildCookies(memberId: string): Promise<readonly string[]> {
    const browserSecret = this.secrets.createSecret();
    const proof = await this.toProof(browserSecret, memberId);
    if (proof === null) return [];
    const maxAge = String(knownBrowserRules.lifetimeMs / 1000);
    return [
      `${knownBrowserRules.cookieName}=${browserSecret}.${proof}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`,
    ];
  }

  /**
   * Finds out whether a person has signed in in this browser before. Ask after the answer has left: the time it takes must not
   * tell whether there is such a person.
   *
   * @param request - the request of the browser.
   * @param memberId - the person, `member.id`.
   * @returns what names the browser, for a count of its own; `null` for a browser that is not known for this person.
   */
  async readSecret(request: Request, memberId: string): Promise<string | null> {
    const value = cookiePattern.exec(request.headers.get('Cookie') ?? '')?.[1];
    if (value === undefined) return null;
    const [browserSecret = '', givenProof = ''] = value.split('.');
    const proof = await this.toProof(browserSecret, memberId);
    return proof !== null && isSameSecret(givenProof, proof) ? browserSecret : null;
  }

  /** @returns the hash that only this server can make; `null` before the set-up. */
  private async toProof(browserSecret: string, memberId: string): Promise<string | null> {
    const [page] = await this.reader.readAll<IKeyRow>({
      sql: 'SELECT suppressionKey FROM page ORDER BY id LIMIT 1',
      values: [],
    });
    return page === undefined
      ? null
      : hashWithPageKey(page.suppressionKey, `knownBrowser ${memberId} ${browserSecret}`);
  }
}
