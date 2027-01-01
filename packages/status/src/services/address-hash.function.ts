/**
 * Hashes a subscriber's address with the page's own key (F50, appendix §A). `subscriber` finds a person by it, and `suppression`
 * keeps nothing else of somebody who left.
 *
 * @param suppressionKey - `page.suppressionKey`.
 * @param address - the address in the one spelling it is stored in.
 * @returns 64 lower-case hexadecimal characters.
 */
export function hashSubscriberAddress(suppressionKey: string, address: string): Promise<string> {
  return hashWithPageKey(suppressionKey, address);
}

/**
 * Hashes a text with the page's own key: HMAC-SHA-256.
 *
 * @param suppressionKey - `page.suppressionKey`. Without it nobody can try texts against the hashes, so it goes nowhere.
 * @param text - the text. One that is no address starts with a word for what it is, or an address in it would have the hash that
 *   the person has.
 * @returns 64 lower-case hexadecimal characters.
 */
export async function hashWithPageKey(suppressionKey: string, text: string): Promise<string> {
  const encoder = new TextEncoder();
  const algorithm = { name: 'HMAC', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(suppressionKey),
    algorithm,
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(text));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}
