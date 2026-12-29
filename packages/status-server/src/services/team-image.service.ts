import {
  type ImageKind,
  type IPublishTarget,
  resolvePublishHeaders,
  toAssetKey,
} from '@stainlex/status';

import { RequestRefusedException } from '../exceptions/request-refused.exception.js';

/** The key of an image of the team, and of nothing else in the store. The ending is one that `ImageKind` has. */
const imageKeyPattern = /^assets\/[\da-f]{32}\.(?:png|jpg|webp|ico)$/;

/** An image's address holds its hash, so it never changes. */
const imageCacheControl = 'public, max-age=31536000, immutable';

/**
 * Keeps the team's logos and icon in the public store, under `assets/<hash>.<ending>`, and gives them to the admin's own
 * pages (F50, design appendix §E).
 *
 * @remarks
 * What somebody uploads is stored before it is saved, so that it can be looked at first. Nothing names it until then, and
 * the publisher deletes it after a day.
 */
export class TeamImageService {
  /** @param target - the public store. */
  constructor(private readonly target: IPublishTarget) {}

  /** @returns whether a key from outside names an image. */
  isImageKey(key: string): boolean {
    return imageKeyPattern.test(key);
  }

  /**
   * Stores an image.
   *
   * @param bytes - the file.
   * @param kind - what its bytes say it is, which decides its name and its type.
   * @returns its key.
   */
  async store(bytes: Uint8Array<ArrayBuffer>, kind: ImageKind): Promise<string> {
    const key = await toAssetKey(bytes, kind);
    await this.target.write(key, bytes, resolvePublishHeaders(key));
    return key;
  }

  /**
   * Stores an image once more just before it is saved, so that the publisher does not take it for one that was forgotten.
   *
   * @param key - its key.
   * @returns whether it was still there.
   */
  async renew(key: string): Promise<boolean> {
    const bytes = await this.read(key);
    if (bytes === null) {
      return false;
    }
    await this.target.write(key, bytes, resolvePublishHeaders(key));
    return true;
  }

  /**
   * Reads an image.
   *
   * @param key - its key.
   * @returns the file; `null` when it is gone, or the key names something else.
   */
  async read(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    return this.isImageKey(key) ? this.target.readBytes(key) : null;
  }

  /**
   * Answers with an image, for a page of the admin. Anybody may have it, as on the public page.
   *
   * @param key - its key.
   * @returns the answer, with the type our own ending stands for; rejects with 404 when there is no such image.
   */
  async serve(key: string): Promise<Response> {
    const bytes = await this.read(key);
    if (bytes === null) {
      throw new RequestRefusedException(404);
    }
    return new Response(bytes, {
      headers: {
        'Content-Type': resolvePublishHeaders(key).contentType,
        'Cache-Control': imageCacheControl,
      },
    });
  }
}
