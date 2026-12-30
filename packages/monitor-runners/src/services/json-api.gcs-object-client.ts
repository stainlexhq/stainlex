import type { IHttpRequester, IMonitorHttpExchange } from '@stainlex/monitor';

import {
  gcpRequestTimeoutMs,
  gcsApiOrigin,
  gcsReadAttempts,
} from '../constants/gcp-endpoint.constant.js';
import type { IGcsListedObject } from '../interfaces/i-gcs-listed-object.js';
import type { IGcsListingPage } from '../interfaces/i-gcs-listing-page.js';
import type { IGcsObjectClient } from '../interfaces/i-gcs-object-client.js';
import type { IGcsObjectRead } from '../interfaces/i-gcs-object-read.js';
import type { IGcsObjectWrite } from '../interfaces/i-gcs-object-write.js';
import type { IGcsWriteResult } from '../interfaces/i-gcs-write-result.js';
import type { IGcpTokenProvider } from '../ports/gcp-token-provider.port.js';
import { readGeneration, readListingPage, readWrittenGeneration } from './gcs-response.function.js';
import { buildGcsUpload } from './gcs-upload.function.js';

const preconditionFailedStatus = 412;
const notFoundStatus = 404;

/** What Cloud Storage answers when one object is written more often than about once a second. */
const tooManyRequestsStatus = 429;

/** What Cloud Storage answers to a piece that is not the last; it names no other address, so it is no redirect. */
const moreExpectedStatus = 308;

/**
 * The Cloud Storage JSON API over `IHttpRequester` (F48, M16 task 1040, G17), with the Cloud Run service account's
 * token; the Google SDK is not used.
 *
 * @remarks
 * A read is two calls: the metadata, for the generation, then the bytes pinned to that generation with
 * `ifGenerationMatch`, so the text and the generation always belong together; when the object was replaced or
 * deleted between the two, the read begins again. A write is one `uploadType=media`
 * upload, or a `multipart` one when the object has a cache header, carrying `ifGenerationMatch`. No message names a
 * token or an object's body.
 */
export class JsonApiGcsObjectClient implements IGcsObjectClient {
  /**
   * @param httpRequester - sends the calls.
   * @param tokenProvider - gives the bearer token.
   * @param origin - Cloud Storage's origin; specs point it at a fake.
   */
  constructor(
    private readonly httpRequester: IHttpRequester,
    private readonly tokenProvider: IGcpTokenProvider,
    private readonly origin: string = gcsApiOrigin,
  ) {}

  /**
   * Reads one object and its generation, again while another run replaces it between the two calls: that is no failure
   * of the store, and a caller that took it for one would leave out what it had to write.
   *
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @returns the text and generation; neither when the object is missing, and the problem when it could not be read,
   *   a failure to get a token or an unreadable answer included; never a rejection.
   */
  async read(bucket: string, name: string): Promise<IGcsObjectRead> {
    const objectUrl = `${this.origin}/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}`;
    try {
      for (let attempt = 1; attempt <= gcsReadAttempts; attempt += 1) {
        const read = await this.readObject(objectUrl);
        if (read !== null) {
          return read;
        }
      }
      const problem = `the object was replaced during each of ${String(gcsReadAttempts)} reads`;
      return { text: null, generation: null, problem };
    } catch (error) {
      return { text: null, generation: null, problem: this.describeFault(error, 'read') };
    }
  }

  /**
   * Reads one object that is no text.
   *
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @returns the bytes; `null` when the object is missing; rejects when it cannot be read.
   */
  async readBytes(bucket: string, name: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const exchange = await this.send(
      'GET',
      `${this.origin}/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}?alt=media`,
      {},
      null,
    );
    if (exchange.failure === null && exchange.status === notFoundStatus) {
      return null;
    }
    const problem = this.describeProblem(exchange, 'read');
    if (problem !== null) {
      throw new Error(problem);
    }
    return Uint8Array.from(exchange.body);
  }

  /**
   * Writes one object, only while its generation is the one given.
   *
   * @param object - the object, with the generation it must still have.
   * @returns whether it was written, whether the precondition failed, why not, and its new generation; a failure to get
   *   a token is a problem here, never a rejection.
   */
  async write(object: IGcsObjectWrite): Promise<IGcsWriteResult> {
    const upload = buildGcsUpload(object);
    const query = new URLSearchParams({ uploadType: upload.uploadType, name: object.name });
    if (object.ifGenerationMatch !== null) {
      query.set('ifGenerationMatch', object.ifGenerationMatch);
    }
    try {
      const exchange = await this.send(
        'POST',
        `${this.origin}/upload/storage/v1/b/${encodeURIComponent(object.bucket)}/o?${query.toString()}`,
        { 'content-type': upload.contentType },
        upload.body,
      );
      const problem = this.describeProblem(exchange, 'write');
      return {
        isWritten: problem === null,
        isPreconditionFailed:
          exchange.failure === null && exchange.status === preconditionFailedStatus,
        problem,
        generation: problem === null ? readWrittenGeneration(exchange.body) : null,
        ...(exchange.failure === null && exchange.status === tooManyRequestsStatus
          ? { isThrottled: true }
          : {}),
      };
    } catch (error) {
      return {
        isWritten: false,
        isPreconditionFailed: false,
        problem: this.describeFault(error, 'write'),
        generation: null,
      };
    }
  }

  /**
   * Writes one object piece by piece: a resumable upload, whose size is told with the last piece
   * (https://docs.cloud.google.com/storage/docs/performing-resumable-uploads, retrieved 2026-12-29). One that is not finished
   * ends by itself after a week.
   *
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @param pieces - its bytes, each piece but the last of `uploadPieceBytes`.
   * @param contentType - the object's media type.
   * @returns once the object is in place; rejects otherwise.
   */
  async writePieces(
    bucket: string,
    name: string,
    pieces: AsyncIterable<Uint8Array>,
    contentType: string,
  ): Promise<void> {
    const query = new URLSearchParams({ uploadType: 'resumable', name });
    const opening = await this.send(
      'POST',
      `${this.origin}/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?${query.toString()}`,
      { 'x-upload-content-type': contentType },
      null,
    );
    const sessionUrl = opening.headers.location;
    const problem = this.describeProblem(opening, 'write');
    if (problem !== null || sessionUrl === undefined) {
      throw new Error(problem ?? 'Cloud Storage named no address for the upload');
    }
    let sentBytes = 0;
    let waiting: Uint8Array | null = null;
    for await (const piece of pieces) {
      // Only the last piece may say the size of the whole, so each waits until the next one is there.
      if (waiting !== null) sentBytes += await this.sendPiece(sessionUrl, waiting, sentBytes, '*');
      waiting = piece;
    }
    const last = waiting ?? new Uint8Array();
    await this.sendPiece(sessionUrl, last, sentBytes, String(sentBytes + last.byteLength));
  }

  /**
   * Lists the names of the objects under a prefix.
   *
   * @param bucket - the bucket.
   * @param prefix - the names' common start.
   * @returns every name, across pages; rejects when a page cannot be read.
   */
  async list(bucket: string, prefix: string): Promise<string[]> {
    return (await this.readListing(bucket, prefix)).flatMap((page) => page.names);
  }

  /**
   * Lists the objects under a prefix with their generations and modification times.
   *
   * @param bucket - the bucket.
   * @param prefix - the names' common start; empty for the whole bucket.
   * @returns every object, across pages; rejects when a page cannot be read or names an object without a generation,
   *   a modification time or a size.
   */
  async listObjects(bucket: string, prefix: string): Promise<IGcsListedObject[]> {
    const pages = await this.readListing(bucket, prefix);
    if (pages.some((page) => page.objects.length !== page.names.length)) {
      throw new Error(
        'Cloud Storage listed an object without a generation, a modification time or a size',
      );
    }
    return pages.flatMap((page) => page.objects);
  }

  /**
   * Deletes one object.
   *
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @returns once the object is gone, a missing one included; rejects when it cannot be deleted.
   */
  async delete(bucket: string, name: string): Promise<void> {
    const exchange = await this.send(
      'DELETE',
      `${this.origin}/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}`,
      {},
      null,
    );
    if (exchange.failure === null && exchange.status === notFoundStatus) {
      return;
    }
    const problem = this.describeProblem(exchange, 'delete');
    if (problem !== null) {
      throw new Error(problem);
    }
  }

  /**
   * Reads a listing page by page; a page may be empty and still name a next one
   * (https://docs.cloud.google.com/storage/docs/json_api/v1/objects/list, retrieved 2026-12-29).
   */
  private async readListing(bucket: string, prefix: string): Promise<IGcsListingPage[]> {
    const pages: IGcsListingPage[] = [];
    let pageToken: string | undefined;
    do {
      const query = new URLSearchParams({ prefix });
      if (pageToken !== undefined) {
        query.set('pageToken', pageToken);
      }
      const exchange = await this.send(
        'GET',
        `${this.origin}/storage/v1/b/${encodeURIComponent(bucket)}/o?${query.toString()}`,
        {},
        null,
      );
      const problem = this.describeProblem(exchange, 'list');
      if (problem !== null) {
        throw new Error(problem);
      }
      const page = readListingPage(exchange.body);
      pages.push(page);
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken !== undefined);
    return pages;
  }

  /**
   * Sends one piece of an upload.
   *
   * @param sessionUrl - the address Cloud Storage gave the upload.
   * @param piece - its bytes.
   * @param startByte - where they begin in the object.
   * @param totalSize - the object's size with the last piece, `*` with any other.
   * @returns how many bytes were sent; rejects when Cloud Storage did not keep them all.
   */
  private async sendPiece(
    sessionUrl: string,
    piece: Uint8Array,
    startByte: number,
    totalSize: string,
  ): Promise<number> {
    const lastByte = startByte + piece.byteLength - 1;
    const range = piece.byteLength === 0 ? '*' : `${String(startByte)}-${String(lastByte)}`;
    const headers = { 'content-range': `bytes ${range}/${totalSize}` };
    const exchange = await this.send('PUT', sessionUrl, headers, piece);
    const isKept =
      exchange.failure === null &&
      exchange.status === moreExpectedStatus &&
      exchange.headers.range === `bytes=0-${String(lastByte)}`;
    const problem = totalSize === '*' && isKept ? null : this.describeProblem(exchange, 'write');
    if (problem !== null) throw new Error(problem);
    return piece.byteLength;
  }

  /**
   * Runs the two reads of one object; rejects only with a fault whose message names no token or body.
   *
   * @returns the read; `null` when the object was replaced or deleted between the two.
   */
  private async readObject(objectUrl: string): Promise<IGcsObjectRead | null> {
    const metadata = await this.send('GET', objectUrl, {}, null);
    if (metadata.failure === null && metadata.status === notFoundStatus) {
      return { text: null, generation: null, problem: null };
    }
    const metadataProblem = this.describeProblem(metadata, 'read');
    if (metadataProblem !== null) {
      return { text: null, generation: null, problem: metadataProblem };
    }
    const generation = readGeneration(metadata.body);
    const bytes = await this.send(
      'GET',
      `${objectUrl}?alt=media&ifGenerationMatch=${encodeURIComponent(generation)}`,
      {},
      null,
    );
    const problem = this.describeProblem(bytes, 'read');
    if (problem === null) {
      return { text: new TextDecoder().decode(bytes.body), generation, problem: null };
    }
    const isChangedMeanwhile =
      bytes.failure === null &&
      (bytes.status === preconditionFailedStatus || bytes.status === notFoundStatus);
    return isChangedMeanwhile ? null : { text: null, generation: null, problem };
  }

  private async send(
    method: string,
    url: string,
    headers: Record<string, string>,
    body: Uint8Array | null,
  ): Promise<IMonitorHttpExchange> {
    return this.httpRequester.send(
      {
        method,
        url,
        headers: { ...headers, authorization: `Bearer ${await this.tokenProvider.getToken()}` },
        body,
        timeoutMs: gcpRequestTimeoutMs,
        allowedHosts: [],
      },
      AbortSignal.timeout(gcpRequestTimeoutMs),
    );
  }

  /** @returns why an exchange is not a success, naming the cause and never the body; `null` for a `2xx`. */
  private describeProblem(exchange: IMonitorHttpExchange, action: string): string | null {
    if (exchange.failure !== null) {
      return `Cloud Storage could not be reached to ${action}: ${exchange.failure.reason}`;
    }
    const isSuccess = exchange.status >= 200 && exchange.status < 300;
    return isSuccess ? null : `Cloud Storage answered ${String(exchange.status)} to ${action}`;
  }

  /** @returns why a call failed before an answer arrived (a token, an unreadable answer); those messages hold no token or body. */
  private describeFault(error: unknown, action: string): string {
    return error instanceof Error ? error.message : `Cloud Storage could not be used to ${action}`;
  }
}
