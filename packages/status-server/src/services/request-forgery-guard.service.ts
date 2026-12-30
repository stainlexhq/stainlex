import { forgedRequestWords, otherSessionWords } from '../constants/refusal-words.constant.js';
import { RequestRefusedException } from '../exceptions/request-refused.exception.js';
import { formTokenField } from './admin-form.service.js';
import { isSameSecret } from './is-same-secret.function.js';

/** The same answer for every reason, so that it does not tell a stranger which check to work on. */
function toForgedRequestRefusal(): RequestRefusedException {
  return new RequestRefusedException(403, new Map(), forgedRequestWords);
}

/**
 * Refuses what another site makes a browser send (F50, design part 3 §15). The headers are the first check, and the token
 * of the form the second, because OWASP calls the first not enough alone.
 *
 * @remarks
 * It is for requests to which a browser adds a cookie by itself. An API call has no cookie: its key is in a header that no
 * other site can make a browser send, so it needs none of this.
 */
export class RequestForgeryGuardService {
  private readonly ownOrigin: string;

  /** @param adminUrl - `adminUrl` of `status.yml`. The request's own `Host` is never believed: the caller writes it. */
  constructor(adminUrl: string) {
    this.ownOrigin = new URL(adminUrl).origin;
  }

  /**
   * Refuses a request that could change something and does not come from a page of ours.
   *
   * @param request - the request.
   * @throws {RequestRefusedException} 403 without our own `Origin`, which every browser sends with a form, or with a
   *   `Sec-Fetch-Site` that is not `same-origin`. A browser that does not know the second header passes without it.
   */
  assertFromOwnPage(request: Request): void {
    const site = request.headers.get('Sec-Fetch-Site') ?? 'same-origin';
    if (request.headers.get('Origin') !== this.ownOrigin || site !== 'same-origin') {
      throw toForgedRequestRefusal();
    }
  }

  /**
   * Refuses a read that a page of another site has hidden in itself, as a picture or a frame.
   *
   * @param request - the request, which changes nothing.
   * @throws {RequestRefusedException} 403 for a request of another site that is not a visit. A link to us is one.
   * @remarks
   * The read itself would tell the other site nothing. But it is counted, so ten pictures of `/sign-in` on a stranger's
   * page would use up the limit of whoever looks at it, and lock them out.
   */
  assertNotEmbeddedElsewhere(request: Request): void {
    const site = request.headers.get('Sec-Fetch-Site') ?? 'none';
    const isFromElsewhere = site !== 'same-origin' && site !== 'none';
    if (isFromElsewhere && request.headers.get('Sec-Fetch-Dest') !== 'document') {
      throw toForgedRequestRefusal();
    }
  }

  /**
   * Refuses a form without the token of the session.
   *
   * @param request - the request, its body whole; it is read from a copy.
   * @param formToken - the token of the session the request came with.
   * @throws {RequestRefusedException} 403 when the body is no form, or has no token, another one or several. The page of
   *   the refusal keeps the form and asks the person: {@link assertFromOwnPage} has to come first, or another site could
   *   have its own text shown there.
   */
  async assertFormToken(request: Request, formToken: string): Promise<void> {
    const [givenToken, ...otherTokens] = await this.readFormTokens(request);
    const isOneText = typeof givenToken === 'string' && otherTokens.length === 0;
    if (!isOneText || !isSameSecret(givenToken, formToken)) {
      throw new RequestRefusedException(403, new Map(), otherSessionWords);
    }
  }

  /** @returns every value of the token's field; none when the body is no form. */
  private async readFormTokens(request: Request): Promise<Array<string | File>> {
    try {
      return (await request.clone().formData()).getAll(formTokenField);
    } catch {
      return [];
    }
  }
}
