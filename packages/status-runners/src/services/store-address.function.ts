import { removeTrailingSlashes } from '@stainlex/status';

import { StoreAddressInvalidException } from '../exceptions/store-address-invalid.exception.js';
import type { IStoreAddress } from '../interfaces/i-store-address.js';

/** A bucket's name has no `:` and no `@`, so a key pasted before it is refused. */
const storeAddressPattern = /^(s3|gs):\/\/([\w.-]+)(?:\/(.*))?$/;

/** A URL scheme at the start of an address; two characters at least, since `C:/` is a folder on Windows. */
const urlSchemePattern = /^[a-z][a-z0-9+.-]+:\/\//i;

/**
 * Reads the address of a store, as `publishTo` and `backupTo` give it (F50, appendix §B).
 *
 * @param address - an `s3://` or `gs://` address, or the path of a folder.
 * @returns the parts of an object store's address; `null` for a folder.
 * @throws StoreAddressInvalidException when it is empty, names no bucket or has another scheme.
 */
export function parseStoreAddress(address: string): IStoreAddress | null {
  const [, scheme, bucket, prefix = ''] = storeAddressPattern.exec(address) ?? [];
  if (scheme !== undefined && bucket !== undefined) {
    return { scheme: scheme === 's3' ? 's3' : 'gs', bucket, prefix: removeTrailingSlashes(prefix) };
  }
  if (urlSchemePattern.test(address) || address.trim() === '') {
    throw new StoreAddressInvalidException();
  }
  return null;
}
