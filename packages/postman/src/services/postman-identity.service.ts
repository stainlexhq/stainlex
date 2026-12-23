import { createHash } from 'node:crypto';

import type { IOutputFile } from '@stainlex/writer-kit';

import {
  postmanCollectionFileSuffix,
  postmanCollectionSchemaUrl,
  postmanEnvironmentFileSuffix,
  postmanIdNamespace,
} from '../constants/postman-identity.constant.js';
import { PostmanEnvironmentNamesCollideException } from '../exceptions/postman-environment-names-collide.exception.js';
import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanCollectionFilesInput } from '../interfaces/i-postman-collection-files-input.js';
import type { IPostmanEnvironment } from '../interfaces/i-postman-environment.js';
import type { IPostmanFolder, TPostmanItem } from '../interfaces/i-postman-folder.js';
import type { IPostmanRequestItem } from '../interfaces/i-postman-request-item.js';

/** The bytes of the namespace UUID, decoded once. */
const namespaceBytes = Buffer.from(postmanIdNamespace.replaceAll('-', ''), 'hex');

/**
 * Gives a collection its stable IDs and turns it into files (design §3.5, PC-7).
 *
 * @remarks
 * Every ID is a UUID version 5 (RFC 9562: SHA-1 over the namespace bytes then the key) of a key read from the
 * collection itself, so the same SDK always gets the same IDs. The IDs are what Postman shows and what a re-import keeps; `push` does not match by ID, it matches requests by their key (method and path). The assembler (1405)
 * must produce the collection in this shape:
 *
 * - the collection's key is `info.name`;
 * - a folder's key is its resource path: the names of the folder and its ancestor folders joined with `.`
 *   (`cards.transactions`);
 * - a request's key is its method path: the request item's `name`, already dotted (`cards.transactions.list`); a
 *   client method at the root has no folder and its name is just the method name;
 * - a saved response's key is its request's method path and its zero-based index in the request's `response` list.
 *
 * Each key is prefixed with its kind (`collection`, `folder`, `request`, `response`) so a root method and a folder
 * of one name never share an ID.
 */
export class PostmanIdentityService {
  /**
   * Sets `info._postman_id` and every folder, request and saved response `id`, and `info.schema`, in place.
   *
   * @param collection - a collection in the shape the class JSDoc describes; its folders and requests must be named.
   */
  applyStableIds(collection: IPostmanCollection): void {
    collection.info._postman_id = this.deriveId('collection', collection.info.name);
    collection.info.schema = postmanCollectionSchemaUrl;
    this.applyItemIds(collection.item, []);
  }

  /**
   * Serialises a collection and its environments: two-space JSON in the objects' key order, LF, one final newline.
   *
   * @param input - the collection (with its IDs applied) and the environments.
   * @returns the collection file first, then one file per environment in order, named
   *   `<slug>.postman_collection.json` and `<slug>.<environment slug>.postman_environment.json`; a name with no letter
   *   or digit slugs as `collection` or `environment`.
   * @throws PostmanEnvironmentNamesCollideException (`Postman/EnvironmentNamesCollide`, exit 2) when two environments
   *   would write the same file.
   */
  toCollectionFiles(input: IPostmanCollectionFilesInput): IOutputFile[] {
    const slug = this.toSlug(input.collection.info.name, 'collection');
    const namesByPath = new Map<string, string>();
    const environmentFiles = input.environments.map((environment) => {
      const path = `${slug}.${this.toSlug(environment.name, 'environment')}${postmanEnvironmentFileSuffix}`;
      const firstName = namesByPath.get(path);
      if (firstName !== undefined) {
        throw new PostmanEnvironmentNamesCollideException(firstName, environment.name, path);
      }
      namesByPath.set(path, environment.name);
      return { path, content: this.toJson(environment) };
    });
    return [
      { path: `${slug}${postmanCollectionFileSuffix}`, content: this.toJson(input.collection) },
      ...environmentFiles,
    ];
  }

  private applyItemIds(items: TPostmanItem[], folderPath: string[]): void {
    for (const item of items) {
      if ('request' in item) {
        this.applyRequestIds(item);
      } else {
        this.applyFolderIds(item, folderPath);
      }
    }
  }

  private applyFolderIds(folder: IPostmanFolder, parentPath: string[]): void {
    const folderPath = [...parentPath, this.requireName(folder.name)];
    folder.id = this.deriveId('folder', folderPath.join('.'));
    this.applyItemIds(folder.item, folderPath);
  }

  private applyRequestIds(requestItem: IPostmanRequestItem): void {
    const methodPath = this.requireName(requestItem.name);
    requestItem.id = this.deriveId('request', methodPath);
    requestItem.response?.forEach((response, index) => {
      response.id = this.deriveId('response', `${methodPath}#${index}`);
    });
  }

  /**
   * Derives the stable ID of one key: the one UUID v5 derivation of the package, also used for environment IDs.
   *
   * @param kind - what the key names (`collection`, `folder`, `request`, `response`, `environment`), so keys of two
   *   kinds never share an ID.
   * @param key - the stable key.
   * @returns the UUID v5 of `<kind>:<key>` under the fixed namespace (RFC 9562 §5.5).
   */
  deriveId(kind: string, key: string): string {
    const digest = createHash('sha1')
      .update(namespaceBytes)
      .update(`${kind}:${key}`, 'utf8')
      .digest();
    const bytes = digest.subarray(0, 16);
    bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x50, 6);
    bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
    const hex = bytes.toString('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  /**
   * A name as a file-name part: lower case, every run of other characters one `-`, none at either end.
   *
   * @param name - the collection's or the environment's name.
   * @param fallback - the part used when nothing of the name is left.
   */
  private toSlug(name: string, fallback: string): string {
    const slug = name
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/^-+|-+$/g, '');
    return slug === '' ? fallback : slug;
  }

  /**
   * The name an item's IDs are keyed by.
   *
   * @param name - the folder's or the request's name.
   * @returns the name.
   * @throws Error when the item has none: the assembler names every item, so an unnamed one is a fault in stainlex,
   *   and keying it by `''` would give two such items one ID.
   */
  private requireName(name: string | undefined): string {
    if (name === undefined || name === '') {
      throw new Error('A Postman collection item has no name to derive its ID from.');
    }
    return name;
  }

  private toJson(value: IPostmanCollection | IPostmanEnvironment): string {
    return `${JSON.stringify(value, null, 2)}\n`;
  }
}
