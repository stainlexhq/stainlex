import { hashBytes } from './hash-bytes.function.js';

/** Where the assets are in the store. */
export const assetFolder = 'assets/';

/**
 * Names an asset by the hash of its bytes, so that its address never shows something else (F50, design appendix §E).
 *
 * @param bytes - the file.
 * @param extension - its ending, which decides the type it is served as.
 * @returns the key, such as `assets/<hash>.png`.
 */
export async function toAssetKey(
  bytes: Uint8Array<ArrayBuffer>,
  extension: string,
): Promise<string> {
  // Half of the hash tells two versions apart, as for the admin's own files.
  const hash = (await hashBytes(bytes)).slice(0, 32);
  return `${assetFolder}${hash}.${extension}`;
}
