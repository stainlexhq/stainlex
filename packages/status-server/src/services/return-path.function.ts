import { returnPathRules } from '../constants/return-path-rules.constant.js';
import { toCookiePattern } from './cookie-pattern.function.js';

/**
 * The characters a path of ours is made of. Everything else is refused, not repaired: a browser drops a tab or a line
 * break and reads `\` as `/`, and either makes another host of what looks like a path. `;` and `,` would end the cookie.
 */
const pathPattern = /^\/[\w\-.~%!$&'()*+=:@/?]*$/;

/** Screens that only lead to a sign-in or out: there is no use in coming back to one. */
const signInPattern = /^\/sign-(?:in|out)(?:[/?]|$)/;

/** Our cookie in the header `Cookie`. */
const cookiePattern = toCookiePattern(returnPathRules.cookieName, '[^;]*');

/** @returns whether a text is a path of this host and nothing else. */
function isOwnPath(text: string): boolean {
  return text.length <= returnPathRules.maxLength && pathPattern.test(text) && !text.includes('//');
}

/**
 * Decides where a person goes after a sign-in (F50, task 1759): the page they wanted, such as the incident of an alert.
 *
 * @param text - the address they came with. It is the caller's text, wherever it was kept since.
 * @returns a path of our own admin; `null` for Home, and for anything that is not one.
 * @remarks
 * Without the check, a link to our own sign-in could lead on to a stranger's copy of it. So call it on every way in, and
 * once more on the way out.
 */
export function resolveReturnPath(text: string | null | undefined): string | null {
  if (typeof text !== 'string' || !isOwnPath(text)) {
    return null;
  }
  const { pathname, search } = new URL(text, 'https://admin.invalid');
  // The browser takes `.` and `..` out as well, so what is left is what counts.
  const path = `${pathname}${search}`;
  return path === '/' || !isOwnPath(path) || signInPattern.test(path) ? null : path;
}

/**
 * Reads the page a browser wanted when it opened the sign-in screen, for a way in that does not begin there, as the link
 * of the host does not.
 *
 * @param request - the request.
 * @returns the path; `null` for Home.
 */
export function readReturnPath(request: Request): string | null {
  return resolveReturnPath(cookiePattern.exec(request.headers.get('Cookie') ?? '')?.[1]);
}

/**
 * Makes the cookie that keeps the wanted page while somebody signs in.
 *
 * @param path - what {@link resolveReturnPath} gave; `null` takes the cookie away.
 * @returns the value of the header `Set-Cookie`.
 */
export function buildReturnCookie(path: string | null): string {
  const maxAgeSeconds = path === null ? 0 : returnPathRules.lifetimeMs / 1000;
  return `${returnPathRules.cookieName}=${path ?? ''}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${String(maxAgeSeconds)}`;
}

/**
 * Answers a sign-in that worked: the browser goes on to the wanted page with its new session, and the page is forgotten.
 *
 * @param request - the request that ended the sign-in.
 * @param path - what {@link resolveReturnPath} gave.
 * @param sessionCookies - the headers `Set-Cookie` of the session, as `SessionService.startSession` gave them.
 * @returns the answer.
 */
export function buildSignedInAnswer(
  request: Request,
  path: string | null,
  sessionCookies: readonly string[],
): Response {
  const headers = new Headers({ Location: path ?? '/' });
  sessionCookies.forEach((cookie) => headers.append('Set-Cookie', cookie));
  if (cookiePattern.test(request.headers.get('Cookie') ?? '')) {
    headers.append('Set-Cookie', buildReturnCookie(null));
  }
  return new Response(null, { status: 303, headers });
}

/** @returns the address of the sign-in screen that leads back to a path of ours afterwards; to Home for `null`. */
export function toSignInAddress(returnPath: string | null): string {
  if (returnPath === null) {
    return '/sign-in';
  }
  return `/sign-in?${new URLSearchParams({ [returnPathRules.fieldName]: returnPath }).toString()}`;
}
