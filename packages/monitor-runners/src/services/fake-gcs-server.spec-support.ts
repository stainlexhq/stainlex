import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { FakeGcsSessions } from './fake-gcs-sessions.spec-support.js';
import { readFakeGcsUpload } from './fake-gcs-upload.spec-support.js';

/** One object the fake keeps, with the headers it would be served with. */
export interface IFakeGcsObject {
  bytes: Buffer;
  contentType: string | null;
  cacheControl: string | null;
  generation: number;
}

/** One request the fake received, with the headers a spec asserts on. */
export interface IFakeGcsRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  authorization: string | undefined;
  metadataFlavor: string | undefined;
}

/** The instant generation 0 would have; each write is one second after the one before. */
const firstWriteMs = Date.parse('2026-12-28T10:00:00.000Z');

const tokenPath = '/computeMetadata/v1/instance/service-accounts/default/token';
const objectPathPattern = /^\/storage\/v1\/b\/([^/]+)\/o\/(.+)$/;
const listPathPattern = /^\/storage\/v1\/b\/([^/]+)\/o$/;
const uploadPathPattern = /^\/upload\/storage\/v1\/b\/([^/]+)\/o$/;

/**
 * An in-memory stand-in for the Cloud Storage JSON API and the Cloud Run metadata server, on a loopback port, so no
 * spec reaches real GCP (M16 task 1040, G17 and G18).
 *
 * @remarks
 * It enforces `ifGenerationMatch` as Cloud Storage does: `0` writes only when no object of that name exists, any
 * other value only while the object still has that generation, and a failure answers 412 and keeps the object. It
 * records every request, so a spec can assert on the calls made.
 */
export class FakeGcsServer {
  /** Every request received, in arrival order. */
  readonly requests: IFakeGcsRequest[] = [];
  /** How many tokens the metadata path has given. */
  tokensIssued = 0;
  /** The status the next write answers instead of acting, or `null`; spent by one write. */
  failNextWriteWith: number | null = null;
  /** The status the next object read answers instead of acting, or `null`; spent by one read. */
  failNextReadWith: number | null = null;
  /** Awaited before each request is acted on, so that a spec decides the order; `null` for none. */
  beforeAnswer: ((request: IFakeGcsRequest) => Promise<void>) | null = null;
  /** A body the metadata read answers instead of the object's metadata, or `null`. */
  metadataBodyOverride: string | null = null;
  /** The `updated` a listing gives every object instead of its own, or `null`. */
  listedUpdatedOverride: { updated: string | null } | null = null;
  /** The most objects one page of a listing holds. */
  listPageSize = 1000;
  /** How many seconds each issued token lives. */
  tokenLifetimeSeconds = 3600;

  private readonly objects = new Map<string, IFakeGcsObject>();
  private readonly sessions = new FakeGcsSessions((bucket, name, upload) =>
    this.store(bucket, name, upload),
  );
  private generationCounter = 0;
  private readonly server: Server = createServer((request, response) => {
    void this.handle(request, response);
  });

  /** @returns the origin, `http://127.0.0.1:<port>`, once the server is listening. */
  async start(): Promise<string> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, '127.0.0.1', resolve);
    });
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  /** Stops the server. */
  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  /**
   * Puts an object in place, as if an earlier run had written it.
   *
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @param text - the object's text.
   * @returns the generation it was given.
   */
  seed(bucket: string, name: string, text: string): string {
    return this.store(bucket, name, {
      bytes: Buffer.from(text, 'utf8'),
      contentType: null,
      cacheControl: null,
    });
  }

  /**
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @returns the object with its bytes and headers, or `undefined` when it is missing.
   */
  objectOf(bucket: string, name: string): IFakeGcsObject | undefined {
    return this.objects.get(`${bucket}/${name}`);
  }

  /**
   * @param bucket - the bucket.
   * @param name - the object's name.
   * @returns the object's text, or `undefined` when it is missing.
   */
  textOf(bucket: string, name: string): string | undefined {
    return this.objects.get(`${bucket}/${name}`)?.bytes.toString('utf8');
  }

  /**
   * @param bucket - the bucket.
   * @param prefix - the names' common start.
   * @returns the names under the prefix, sorted.
   */
  namesUnder(bucket: string, prefix: string): string[] {
    return [...this.objects.keys()]
      .filter((key) => key.startsWith(`${bucket}/${prefix}`))
      .map((key) => key.slice(bucket.length + 1))
      .sort();
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(String(request.url), 'http://fake');
    const method = String(request.method);
    const received: IFakeGcsRequest = {
      method,
      path: url.pathname,
      query: url.searchParams,
      authorization: request.headers.authorization,
      metadataFlavor: request.headers['metadata-flavor'] as string | undefined,
    };
    this.requests.push(received);
    const body = await this.readBody(request);
    await this.beforeAnswer?.(received);
    if (this.sessions.isPart(url)) {
      this.answerSession(url, request, body, response);
    } else if (url.pathname === tokenPath) {
      this.answerToken(request, response);
    } else if (uploadPathPattern.test(url.pathname) && method === 'POST') {
      this.answerUpload(url, request, body, response);
    } else if (listPathPattern.test(url.pathname)) {
      this.answerList(url, response);
    } else if (objectPathPattern.test(url.pathname)) {
      this.answerObject(url, method, response);
    } else {
      this.reply(response, 404, {});
    }
  }

  private answerToken(request: IncomingMessage, response: ServerResponse): void {
    if (request.headers['metadata-flavor'] !== 'Google') {
      this.reply(response, 403, {});
      return;
    }
    this.tokensIssued += 1;
    this.reply(response, 200, {
      access_token: `token-${this.tokensIssued}`,
      expires_in: this.tokenLifetimeSeconds,
      token_type: 'Bearer',
    });
  }

  private store(bucket: string, name: string, upload: Omit<IFakeGcsObject, 'generation'>): string {
    this.generationCounter += 1;
    this.objects.set(`${bucket}/${name}`, { ...upload, generation: this.generationCounter });
    return String(this.generationCounter);
  }

  /** @returns whether {@link failNextWriteWith} was set, and is spent now. */
  private answerFailure(response: ServerResponse): boolean {
    if (this.failNextWriteWith === null) return false;
    this.reply(response, this.failNextWriteWith, {});
    this.failNextWriteWith = null;
    return true;
  }

  private answerSession(
    url: URL,
    request: IncomingMessage,
    body: Buffer,
    response: ServerResponse,
  ): void {
    if (!this.answerFailure(response)) this.sessions.answer(url, request, body, response);
  }

  private answerUpload(
    url: URL,
    request: IncomingMessage,
    body: Buffer,
    response: ServerResponse,
  ): void {
    const bucket = uploadPathPattern.exec(url.pathname)?.[1] ?? '';
    const name = url.searchParams.get('name') ?? '';
    if (this.answerFailure(response)) return;
    const existing = this.objects.get(`${bucket}/${name}`);
    const expected = url.searchParams.get('ifGenerationMatch');
    const currentGeneration = existing === undefined ? '0' : String(existing.generation);
    if (expected !== null && expected !== currentGeneration) {
      this.reply(response, 412, {});
      return;
    }
    const upload = readFakeGcsUpload(
      url.searchParams.get('uploadType'),
      request.headers['content-type'],
      body,
    );
    this.reply(response, 200, { name, generation: this.store(bucket, name, upload) });
  }

  private answerList(url: URL, response: ServerResponse): void {
    const bucket = listPathPattern.exec(url.pathname)?.[1] ?? '';
    const names = this.namesUnder(bucket, url.searchParams.get('prefix') ?? '');
    const start = Number(url.searchParams.get('pageToken') ?? '0');
    const end = start + this.listPageSize;
    this.reply(response, 200, {
      items: names.slice(start, end).map((name) => {
        const object = this.objectOf(bucket, name);
        const generation = object?.generation ?? 0;
        return {
          name,
          generation: String(generation),
          size: String(object?.bytes.length ?? 0),
          updated: new Date(firstWriteMs + generation * 1000).toISOString(),
          ...this.listedUpdatedOverride,
        };
      }),
      ...(end < names.length ? { nextPageToken: String(end) } : {}),
    });
  }

  private answerObject(url: URL, method: string, response: ServerResponse): void {
    const [, bucket = '', encodedName = ''] = objectPathPattern.exec(url.pathname) ?? [];
    const name = decodeURIComponent(encodedName);
    if (this.takeReadFailure(method, response)) {
      return;
    }
    const object = this.objects.get(`${bucket}/${name}`);
    if (object === undefined) {
      this.reply(response, 404, {});
    } else if (method === 'DELETE') {
      this.objects.delete(`${bucket}/${name}`);
      response.writeHead(204).end();
    } else if (url.searchParams.get('alt') === 'media') {
      this.answerBytes(url, object, response);
    } else {
      this.answerMetadata(name, object, response);
    }
  }

  private answerMetadata(name: string, object: IFakeGcsObject, response: ServerResponse): void {
    if (this.metadataBodyOverride === null) {
      this.reply(response, 200, { name, generation: String(object.generation) });
    } else {
      response.writeHead(200).end(this.metadataBodyOverride);
    }
  }

  private takeReadFailure(method: string, response: ServerResponse): boolean {
    if (this.failNextReadWith === null || method !== 'GET') {
      return false;
    }
    this.reply(response, this.failNextReadWith, {});
    this.failNextReadWith = null;
    return true;
  }

  private answerBytes(url: URL, object: IFakeGcsObject, response: ServerResponse): void {
    const expected = url.searchParams.get('ifGenerationMatch');
    if (expected !== null && expected !== String(object.generation)) {
      this.reply(response, 412, {});
    } else {
      response.writeHead(200, { 'content-type': 'text/plain' }).end(object.bytes);
    }
  }

  private reply(response: ServerResponse, status: number, body: object): void {
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  }

  private async readBody(request: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
  }
}
