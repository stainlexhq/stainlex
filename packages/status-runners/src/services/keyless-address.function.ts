import { toObjectName } from './object-name.function.js';
import { parseStoreAddress } from './store-address.function.js';

/**
 * Gives the web address at which a stranger would find a file of a store, if the store were open to everybody (F50, design
 * part 3 §15).
 *
 * @param address - the store, as `status.yml` has it.
 * @param key - the file's key.
 * @param endpoint - the address of the store's S3 provider; `undefined` or empty for Amazon.
 * @returns the address, with no key and no signature in it; `null` for a folder.
 */
export function toKeylessAddress(
  address: string,
  key: string,
  endpoint: string | undefined,
): string | null {
  const store = parseStoreAddress(address);
  if (store === null) {
    return null;
  }
  const { bucket, scheme } = store;
  const path = toObjectName(store, key);
  if (scheme === 'gs') {
    return `https://storage.googleapis.com/${bucket}/${path}`;
  }
  return (endpoint ?? '') === ''
    ? `https://${bucket}.s3.amazonaws.com/${path}`
    : `${(endpoint ?? '').replace(/\/$/, '')}/${bucket}/${path}`;
}
