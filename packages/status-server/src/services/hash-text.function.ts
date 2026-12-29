/**
 * Hashes a text with SHA-256, to store or look up a value that the database must not hold itself.
 *
 * @param text - the text, such as the secret of a session.
 * @returns 64 lower-case hexadecimal characters.
 * @remarks
 * One plain hash is enough for a secret of `ISecretSource`, because nobody can try 2^256 of them. It does not hide a value
 * that can be guessed, such as an email address or an IP address; it only keeps it from being read at a glance.
 */
export async function hashText(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
