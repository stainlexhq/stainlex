/**
 * Hashes a text with the page's own key: HMAC-SHA-256. Unlike `hashText`, it also hides a text that can be guessed, such as an
 * email address.
 *
 * @param suppressionKey - `page.suppressionKey`. Without it nobody can try texts against the hashes, so it goes nowhere.
 * @param text - the text, which starts with a word for what it is, so that no two kinds of text have the same hash.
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
