/**
 * What the admin's pages may load and who may frame them (F50, design part 3 §15): nothing, but for the server's own
 * files. No script and no style in a page itself runs.
 *
 * @remarks
 * `data:` pictures are the two small marks inside the stylesheet, the tick of a checkbox and the arrow of a list, and the mark of
 * Instatus on the screens of the import.
 */
const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "form-action 'self'",
  "frame-src 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

/**
 * The headers of every answer, errors included. They replace what a route set.
 *
 * @remarks
 * The referrer policy is `same-origin` and not `no-referrer`: with the latter, browsers send `Origin: null` with our own
 * forms, and the check for forged requests could not tell them from a stranger's.
 */
export const securityHeaders: ReadonlyMap<string, string> = new Map([
  ['Content-Security-Policy', contentSecurityPolicy],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
  ['Permissions-Policy', 'camera=(), geolocation=(), microphone=(), payment=()'],
  ['Referrer-Policy', 'same-origin'],
  ['Strict-Transport-Security', 'max-age=31536000'],
  ['X-Content-Type-Options', 'nosniff'],
  ['X-Frame-Options', 'DENY'],
]);

/**
 * What replaces the policy on the page `/api` alone, where a person tries a call of the API (F50, D264): its script may also
 * call our own host, and nobody else's.
 */
export const ownHostCallHeaders: ReadonlyMap<string, string> = new Map([
  ['Content-Security-Policy', `${contentSecurityPolicy}; connect-src 'self'`],
]);

/**
 * What replaces some of them for the preview of the public page (F50, design part 3 §15). It is shown in a frame of our own,
 * and `sandbox` gives it an origin that is nobody's: it runs no script, sends no form, opens no window and cannot reach the
 * admin around it. It loads nothing, because all it needs is in it.
 */
export const previewHeaders: ReadonlyMap<string, string> = new Map([
  [
    'Content-Security-Policy',
    [
      "default-src 'none'",
      'style-src data:',
      'font-src data:',
      'img-src data:',
      "form-action 'none'",
      "base-uri 'none'",
      "frame-ancestors 'self'",
      'sandbox',
    ].join('; '),
  ],
  ['X-Frame-Options', 'SAMEORIGIN'],
]);
