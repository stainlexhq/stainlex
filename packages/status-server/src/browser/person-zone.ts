import { zoneCookieName } from './zone-cookie.js';

const cookieMaxAgeSeconds = 31_536_000;

/** @returns whether the server gets this zone with the next request. */
function isZoneTold(cookie: string): boolean {
  return document.cookie.split('; ').includes(cookie);
}

/**
 * Tells the server the zone of the browser, in a cookie (F50, design part 2 §8.1). A screen that shows the person's own time
 * and was drawn before the server knew the zone is loaded once more, before anybody has typed.
 */
export function tellZone(): void {
  const cookie = `${zoneCookieName}=${new Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  if (isZoneTold(cookie)) {
    return;
  }
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${cookie}; Path=/; Max-Age=${String(cookieMaxAgeSeconds)}; SameSite=Lax${secure}`;
  // A browser that keeps no cookie would load the screen for ever.
  if (isZoneTold(cookie) && document.querySelector('[data-own-zone]') !== null) {
    location.replace(location.href);
  }
}
