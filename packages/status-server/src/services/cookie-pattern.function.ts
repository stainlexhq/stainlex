/**
 * Builds what finds a cookie of ours in the header `Cookie`. Every reader of one builds its pattern here.
 *
 * @param name - the name of the cookie.
 * @param value - what its value is made of, as a pattern.
 * @returns the pattern, with the value as its first group.
 * @remarks
 * Only a plain space may stand before the name, as RFC 6265 has it. Browsers count every other kind of space as a part of the
 * name, and a cookie whose name only looks like one that begins with `__Host-` may come from a neighbouring host.
 */
export function toCookiePattern(name: string, value: string): RegExp {
  return new RegExp(String.raw`(?:^|; *)${name}=(${value})(?:;|$)`);
}
