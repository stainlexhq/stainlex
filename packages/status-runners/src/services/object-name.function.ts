import type { IObjectPrefix } from '../interfaces/i-object-prefix.js';
import type { IStoreAddress } from '../interfaces/i-store-address.js';
import { isPublishKey, requirePublishKey } from './publish-key-path.function.js';

/** @returns what the name of every object of the page begins with. */
function buildNameStart({ prefix }: IObjectPrefix): string {
  return prefix === '' ? '' : `${prefix}/`;
}

/**
 * Turns a key into the name of its object. A page has no ending there (F50, appendix §E).
 *
 * @param location - where the page is.
 * @param key - the file's key.
 * @returns the object's name.
 * @throws PublishKeyInvalidException when the key could not be a file of a published folder.
 */
export function toObjectName(location: IObjectPrefix, key: string): string {
  return `${buildNameStart(location)}${requirePublishKey(key)}`;
}

/**
 * @param location - where the page is.
 * @param prefix - what the listed keys begin with.
 * @returns what the names of their objects begin with.
 */
export function toListedNameStart(location: IObjectPrefix, prefix: string): string {
  return `${buildNameStart(location)}${prefix}`;
}

/**
 * Turns a listed object's name back into its key.
 *
 * @param location - where the page is.
 * @param name - the object's name, which begins with the location's prefix.
 * @returns the key; `null` for an object that no key can name, which a listing leaves out as a folder's does.
 */
export function toListedKey(location: IObjectPrefix, name: string): string | null {
  const key = name.slice(buildNameStart(location).length);
  return isPublishKey(key) ? key : null;
}

/**
 * @param scheme - the scheme of the store's address.
 * @param location - where the page is.
 * @returns the store's address, for a message.
 */
export function formatStoreAddress(
  scheme: IStoreAddress['scheme'],
  { bucket, prefix }: IObjectPrefix,
): string {
  return `${scheme}://${bucket}${prefix === '' ? '' : `/${prefix}`}`;
}
