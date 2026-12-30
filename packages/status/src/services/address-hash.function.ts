/**
 * Hashes a subscriber's address with the page's own key: HMAC-SHA-256 (F50, appendix §A). `subscriber` finds a person by it,
 * and `suppression` keeps nothing else of somebody who left.
 *
 * @param suppressionKey - `page.suppressionKey`. Without it nobody can try addresses against the hashes, so it goes nowhere.
 * @param address - the address in the one spelling it is stored in.
 * @returns 64 lower-case hexadecimal characters.
 */
export async function hashSubscriberAddress(
  suppressionKey: string,
  address: string,
): Promise<string> {
  const encoder = new TextEncoder();
  const algorithm = { name: 'HMAC', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(suppressionKey),
    algorithm,
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(address));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}
