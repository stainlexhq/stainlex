import type { IncomingMessage, ServerResponse } from 'node:http';

import type { IFakeGcsObject } from './fake-gcs-server.spec-support.js';

/** A resumable upload under way. */
interface IFakeGcsSession {
  bucket: string;
  name: string;
  contentType: string;
  bytes: Buffer;
}

/** What a piece says of itself in its `Content-Range`. */
interface IFakeGcsRange {
  /** Where it begins; `null` for a piece without bytes. */
  start: number | null;
  /** The size of the whole object; `null` before the last piece. */
  total: number | null;
}

/** What a piece that is not the last must be a multiple of. */
const pieceUnitBytes = 256 * 1024;

/** @returns what a `Content-Range` says. */
function readRange(header: string | undefined): IFakeGcsRange {
  const [, start, total] = /^bytes (?:(\d+)-\d+|\*)\/(\d+|\*)$/.exec(header ?? '') ?? [];
  if (total === undefined) throw new Error('A piece without a Content-Range');
  return {
    start: start === undefined ? null : Number(start),
    total: total === '*' ? null : Number(total),
  };
}

/** The resumable uploads of {@link FakeGcsServer}, which keep the rules for the size and the order of the pieces. */
export class FakeGcsSessions {
  private readonly sessions = new Map<string, IFakeGcsSession>();

  /** @param store - keeps a finished object, and gives its generation. */
  constructor(
    private readonly store: (
      bucket: string,
      name: string,
      upload: Omit<IFakeGcsObject, 'generation'>,
    ) => string,
  ) {}

  /** @returns whether a request begins such an upload or goes on with one. */
  isPart(url: URL): boolean {
    return this.sessions.has(url.pathname) || url.searchParams.get('uploadType') === 'resumable';
  }

  /** Answers such a request. */
  answer(url: URL, request: IncomingMessage, body: Buffer, response: ServerResponse): void {
    const session = this.sessions.get(url.pathname);
    if (session === undefined) this.begin(url, request, response);
    else this.goOn(session, readRange(request.headers['content-range']), body, response);
  }

  private begin(url: URL, request: IncomingMessage, response: ServerResponse): void {
    const path = `/sessions/${String(this.sessions.size + 1)}`;
    this.sessions.set(path, {
      bucket: url.pathname.split('/')[5] ?? '',
      name: url.searchParams.get('name') ?? '',
      contentType: String(request.headers['x-upload-content-type']),
      bytes: Buffer.alloc(0),
    });
    const location = `http://${String(request.headers.host)}${path}`;
    response.writeHead(200, { location }).end();
  }

  private goOn(
    session: IFakeGcsSession,
    { start, total }: IFakeGcsRange,
    body: Buffer,
    response: ServerResponse,
  ): void {
    const isInOrder = start === null || start === session.bytes.length;
    if (!isInOrder || (total === null && body.length % pieceUnitBytes !== 0)) {
      response.writeHead(400).end();
      return;
    }
    session.bytes = Buffer.concat([session.bytes, body]);
    const { bucket, bytes, contentType, name } = session;
    if (total === null) {
      response.writeHead(308, { range: `bytes=0-${String(bytes.length - 1)}` }).end();
    } else if (total === bytes.length) {
      const generation = this.store(bucket, name, { bytes, contentType, cacheControl: null });
      response.writeHead(200).end(JSON.stringify({ name, generation }));
    } else {
      response.writeHead(400).end();
    }
  }
}
