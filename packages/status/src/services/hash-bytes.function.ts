/**
 * Hashes a file's bytes with SHA-256.
 *
 * @param bytes - the bytes.
 * @returns 64 lower-case hexadecimal characters.
 */
export async function hashBytes(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
