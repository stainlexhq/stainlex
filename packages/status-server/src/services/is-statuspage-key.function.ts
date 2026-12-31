/**
 * Says whether a text can be an API key of Statuspage: one word that fits into a header. Any other would only come back as "no answer".
 *
 * @param text - what somebody gave.
 * @returns whether it can be one.
 */
export function isStatuspageKey(text: string): boolean {
  return /^[\x21-\x7e]{1,500}$/.test(text);
}
