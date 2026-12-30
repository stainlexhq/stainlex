import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { InMemoryS3ObjectClient } from '../../packages/monitor-runners/src/services/in-memory-s3.spec-support.js';

/** How often a held read sends a space, so that its reader sees a slow store and not a dead one. */
const spaceEveryMs = 500;

/** The secret of every key, which the store does not check. */
export const storeSecret = 'MarkedPrivateStoreSecret';

/** Which call is held back. */
export interface IHeldCall {
  /** Whose: the owner of the key. */
  owner: string;
  /** The method; a list is a `GET` of the bucket. */
  method: 'GET' | 'PUT';
  /** The key of the file, or the prefix of the list with `list:` before it. */
  target: RegExp;
}

/** One call held back by a test. */
export interface IHold {
  /** Resolves once the call is there. */
  readonly arrived: Promise<void>;
  /** Lets it go on. @returns once the store has done what the call asked for. */
  release(): Promise<void>;
}

/** A hold with what the store needs of it. */
interface IWaitingHold {
  call: IHeldCall;
  arrive: () => void;
  released: Promise<void>;
  finish: () => void;
}

/** One answer of the store. */
interface IStoreAnswer {
  status: number;
  headers?: Readonly<Record<string, string>>;
  body?: string | Uint8Array;
}

/**
 * An S3 store on this machine (F50, task 1743): the repo's in-memory bucket behind the protocol, so that real command lines
 * use it with their real client. It keeps the conditions of a write, as S3 does.
 *
 * @remarks
 * **A test can hold back one call of one writer**, which is how two writers meet in an order the test chooses, without a clock.
 * - A held **read** gets what was there when it came. Its answer begins at once and ends when it is let go, so no time limit
 *   of the reader matters.
 * - A held **write** happens when it is let go, also when its writer is dead by then, as a write that was on its way does.
 */
export class S3Store {
  /** What the store holds, by `<bucket>/<key>`. */
  readonly files = new InMemoryS3ObjectClient();
  /** Every signed call, as `<owner> <method> <key>`. */
  readonly calls: string[] = [];
  /** The buckets that ignore the conditions of a write, as some stores do. */
  readonly carelessBuckets = new Set<string>();
  private readonly holds: IWaitingHold[] = [];
  private readonly server: Server;

  private constructor() {
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        this.answer(request, response, Buffer.concat(chunks)).catch((error: unknown) => {
          response.destroy(error instanceof Error ? error : undefined);
        });
      });
    });
  }

  /** Opens an empty store on a free port. */
  static async open(): Promise<S3Store> {
    const store = new S3Store();
    await new Promise<void>((resolve) => {
      store.server.listen(0, '127.0.0.1', resolve);
    });
    return store;
  }

  /** Where it is. */
  get endpoint(): string {
    return `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  /** @returns the variables a person sets, with a key of their own. */
  describeKey(owner: string): Record<string, string> {
    return {
      STAINLEX_STATUS_S3_ENDPOINT: this.endpoint,
      STAINLEX_STATUS_S3_ACCESS_KEY_ID: `MarkedPrivateKey-${owner}`,
      STAINLEX_STATUS_S3_SECRET_ACCESS_KEY: storeSecret,
    };
  }

  /** Holds back the next call that fits; each hold takes one. */
  hold(call: IHeldCall): IHold {
    const { promise: arrived, resolve: arrive } = Promise.withResolvers<void>();
    const { promise: released, resolve: letGo } = Promise.withResolvers<void>();
    const { promise: finished, resolve: finish } = Promise.withResolvers<void>();
    this.holds.push({ call, arrive, released, finish });
    return {
      arrived,
      release: async (): Promise<void> => {
        letGo();
        await finished;
      },
    };
  }

  /** @returns the files of a bucket by their keys. */
  readBucket(bucket: string): Map<string, Uint8Array> {
    const start = `${bucket}/`;
    const own = [...this.files.uploads].filter(([name]) => name.startsWith(start));
    return new Map(own.map(([name, { bytes }]) => [name.slice(start.length), bytes]));
  }

  /** Makes the passes under way in a bucket two minutes old, so that no writer waits for them any more. */
  agePasses(bucket: string): void {
    for (const [name, at] of this.files.modifiedAt) {
      if (name.startsWith(`${bucket}/passes/`)) {
        this.files.modifiedAt.set(name, new Date(at.getTime() - 120_000));
      }
    }
  }

  /** Stops it. */
  async close(): Promise<void> {
    await new Promise((resolve) => {
      this.server.close(resolve);
      this.server.closeAllConnections();
    });
  }

  private async answer(
    request: IncomingMessage,
    response: ServerResponse,
    body: Buffer,
  ): Promise<void> {
    const { method = '' } = request;
    const { pathname, searchParams } = new URL(request.url ?? '/', this.endpoint);
    const [bucket = '', ...rest] = decodeURIComponent(pathname).slice(1).split('/');
    const prefix = searchParams.has('list-type') ? (searchParams.get('prefix') ?? '') : null;
    const key = rest.join('/');
    const target = prefix === null ? key : `list:${prefix}`;
    const owner = /Credential=MarkedPrivateKey-([^/]+)/u.exec(request.headers.authorization ?? '');
    if (owner?.[1] === undefined) {
      response.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>');
      return;
    }
    this.calls.push(`${owner[1]} ${method} ${target}`);
    const hold = this.takeHold(owner[1], method, target);
    if (method !== 'GET') {
      hold?.arrive();
      await hold?.released;
      send(response, await this.change(request, bucket, key, body));
      hold?.finish();
      return;
    }
    const answer = await (prefix === null ? this.read(bucket, key) : this.list(bucket, prefix));
    if (hold === null) send(response, answer);
    else await sendWhenReleased(response, answer, hold);
  }

  private takeHold(owner: string, method: string, target: string): IWaitingHold | null {
    const place = this.holds.findIndex(
      ({ call }) => call.owner === owner && call.method === method && call.target.test(target),
    );
    return place === -1 ? null : (this.holds.splice(place, 1)[0] ?? null);
  }

  private async change(
    { headers, method }: IncomingMessage,
    bucket: string,
    key: string,
    body: Buffer,
  ): Promise<IStoreAnswer> {
    if (method === 'DELETE') {
      await this.files.deleteObject(bucket, key);
      return { status: 204 };
    }
    const isCareless = this.carelessBuckets.has(bucket);
    const etag = await this.files.writeObject(bucket, key, Uint8Array.from(body), {
      contentType: headers['content-type'] ?? '',
      ...(headers['cache-control'] === undefined ? {} : { cacheControl: headers['cache-control'] }),
      ...(isCareless || headers['if-match'] === undefined ? {} : { ifMatch: headers['if-match'] }),
      ...(isCareless || headers['if-none-match'] !== '*' ? {} : { ifNoneMatch: '*' as const }),
    });
    if (etag === null) {
      return { status: 412, body: '<Error><Code>PreconditionFailed</Code></Error>' };
    }
    this.files.modifiedAt.set(`${bucket}/${key}`, new Date());
    return { status: 200, headers: { ETag: etag } };
  }

  private async read(bucket: string, key: string): Promise<IStoreAnswer> {
    const body = await this.files.readObjectBytes(bucket, key);
    return body === null
      ? { status: 404, body: '<Error><Code>NoSuchKey</Code></Error>' }
      : { status: 200, headers: { ETag: this.files.etags.get(`${bucket}/${key}`) ?? '' }, body };
  }

  private async list(bucket: string, prefix: string): Promise<IStoreAnswer> {
    const files = await this.files.listObjects(bucket, prefix);
    const items = files.map(
      ({ etag, key, modifiedAt, sizeBytes }) =>
        `<Contents><Key>${key}</Key><ETag>${etag}</ETag><LastModified>${modifiedAt.toISOString()}</LastModified><Size>${String(sizeBytes)}</Size></Contents>`,
    );
    return {
      status: 200,
      headers: { 'Content-Type': 'application/xml' },
      body: `<ListBucketResult><IsTruncated>false</IsTruncated>${items.join('')}</ListBucketResult>`,
    };
  }
}

function send(response: ServerResponse, { body = '', headers = {}, status }: IStoreAnswer): void {
  response.writeHead(status, headers).end(body);
}

/** Begins an answer, and ends it when the test says so. JSON and XML may both begin with spaces. */
async function sendWhenReleased(
  response: ServerResponse,
  { body = '', headers = {}, status }: IStoreAnswer,
  { arrive, finish, released }: IWaitingHold,
): Promise<void> {
  response.writeHead(status, headers);
  response.write(' ');
  const spaces = setInterval(() => response.write(' '), spaceEveryMs);
  arrive();
  await released;
  clearInterval(spaces);
  response.end(body);
  finish();
}
