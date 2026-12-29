/** How many bytes are turned into text at a time: a function takes only so many arguments. */
const chunkSize = 8192;

/**
 * Writes a file as an address that holds it whole, for a page that may load nothing.
 *
 * @param mediaType - the file's type.
 * @param bytes - the file.
 * @returns the address, `data:<type>;base64,…`.
 */
export function toDataAddress(mediaType: string, bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let start = 0; start < bytes.length; start += chunkSize) {
    chunks.push(String.fromCharCode(...bytes.subarray(start, start + chunkSize)));
  }
  return `data:${mediaType};base64,${btoa(chunks.join(''))}`;
}
