import type { IHttpRequester } from '@stainlex/monitor';

import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IPageFileSource } from '../interfaces/i-page-file-source.js';
import { removeTrailingSlashes } from './trailing-slashes.function.js';

/** How long one file may take: the store behind the address may be down, and its CDN may still answer. */
const fileTimeoutMs = 20_000;

/** How long the list of the files may take. It is asked for first, and shows whether the address answers at all. */
const listTimeoutMs = 8_000;

/**
 * Reads the files of a page from where readers open it, which needs no key (F50, design appendix §B): the store itself may be
 * down, or its key gone.
 */
export class PublicPageSourceService implements IPageFileSource {
  readonly address: string;

  /**
   * @param publicUrl - where readers open the page.
   * @param httpRequester - fetches the files.
   */
  constructor(
    publicUrl: string,
    private readonly httpRequester: IHttpRequester,
  ) {
    this.address = removeTrailingSlashes(publicUrl);
  }

  /**
   * Reads one file.
   *
   * @param key - the file's key.
   * @returns the bytes. An answer that is not 200 rejects, 404 too: only files that must be there are asked for.
   */
  async readBytes(key: string): Promise<Uint8Array<ArrayBuffer>> {
    const { body, failure, status } = await this.httpRequester.send(
      {
        method: 'GET',
        url: `${this.address}/${key}`,
        headers: {},
        body: null,
        timeoutMs: key === 'publish.json' ? listTimeoutMs : fileTimeoutMs,
        allowedHosts: [],
      },
      new AbortController().signal,
    );
    if (failure === null && status === 200) return Uint8Array.from(body);
    const reason = failure === null ? `it answered with HTTP ${String(status)}` : failure.reason;
    throw new PublishFailedException(`read "${key}" at ${this.address}`, reason);
  }
}
