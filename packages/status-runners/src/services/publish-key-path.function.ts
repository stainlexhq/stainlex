import { PublishKeyInvalidException } from '../exceptions/publish-key-invalid.exception.js';

/** What a web server serves for a folder, and so where a page without an ending is kept. */
const indexFile = 'index.html';

/** Folder names have no dot, so a file can never stand where a folder is needed, and `..` is no name at all. */
const keyPattern = /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;

/** Names that Windows gives to devices, with any ending; refused everywhere, so a page is the same on every system. */
const deviceNamePattern = /(?:^|\/)(?:con|prn|aux|nul|com\d|lpt\d)(?:[./]|$)/i;

/**
 * Whether a key can name a file of the page. Every target takes these keys and no others, so a page can move from one
 * store to another.
 *
 * @param key - the key.
 * @returns whether it has a path of its own in a published folder.
 */
export function isPublishKey(key: string): boolean {
  return keyPattern.test(key) && !deviceNamePattern.test(key) && !key.endsWith(`/${indexFile}`);
}

/**
 * @param key - the file's key.
 * @returns the same key.
 * @throws PublishKeyInvalidException when it cannot name a file of the page.
 */
export function requirePublishKey(key: string): string {
  if (!isPublishKey(key)) {
    throw new PublishKeyInvalidException(key);
  }
  return key;
}

/**
 * Turns a key into the path of its file in a published folder (F50, appendix §E): `history/2026-12` is kept as
 * `history/2026-12/index.html`, and a key with an ending under its own name.
 *
 * @remarks
 * What a key may hold is a list of allowed characters, so no key leads outside the folder, on any system. Every key has
 * a path of its own, which is why `history/index.html` is refused: it would be the same file as `history`.
 *
 * @param key - the file's key.
 * @returns the path in the folder, with `/` between its parts.
 * @throws PublishKeyInvalidException when the key cannot be a file of the folder.
 */
export function toPublishPath(key: string): string {
  requirePublishKey(key);
  const name = key.slice(key.lastIndexOf('/') + 1);
  return name.includes('.') ? key : `${key}/${indexFile}`;
}

/**
 * Turns the path of a file in a published folder back into its key.
 *
 * @param path - the path in the folder, with `/` between its parts.
 * @returns the key {@link toPublishPath} gives that path for; `null` when there is none, as for `.htaccess`.
 */
export function toPublishKey(path: string): string | null {
  const key = path.endsWith(`/${indexFile}`) ? path.slice(0, -indexFile.length - 1) : path;
  return isPublishKey(key) && toPublishPath(key) === path ? key : null;
}
