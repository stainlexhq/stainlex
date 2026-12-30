import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { resolvePublishHeaders } from '@stainlex/status';

import { S3Store } from './f50-s3-store.ts';

/** The bucket of the outage guide. */
export const pageBucket = 's3://acme-status';

/** A file as a web server or a CDN hands it out. */
export interface IPublicFile {
  body: Uint8Array;
  contentType: string;
}

/** The public store of a page: a folder, or an S3 store. */
export interface IPageStore {
  /** What `--store` and `publishTo` say. */
  readonly address: string;
  /** @returns the variables that open it, with the key of one writer. */
  describeKey(owner: string): Record<string, string>;
  /** @returns every file in it by its path, whoever wrote it. */
  readAll(): Promise<Map<string, Uint8Array>>;
  /** @returns what a stranger gets at a key; `null` when there is nothing. */
  readPublic(key: string): Promise<IPublicFile | null>;
  /** Makes every publishing pass fail, but not the record of a change. @returns what makes them work again. */
  breakPasses(): Promise<() => Promise<void>>;
  /** Lets go of it. */
  close(): Promise<void>;
}

/** Whether something is not there, or is being deleted: Windows refuses such a file until it is gone. */
function isMissing(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    ['ENOENT', 'ENOTDIR', 'EISDIR', 'EPERM'].includes(String(error.code))
  );
}

/** A folder, handed out as any web server does: the address of a folder gives its `index.html`. */
export class FolderPageStore implements IPageStore {
  constructor(readonly address: string) {}

  /** Copies the folder of another page. */
  static async copy({ address }: FolderPageStore, to: string): Promise<FolderPageStore> {
    await cp(address, to, { recursive: true });
    return new FolderPageStore(to);
  }

  describeKey(): Record<string, string> {
    return {};
  }

  async readAll(): Promise<Map<string, Uint8Array>> {
    const files = new Map<string, Uint8Array>();
    await this.collect('', files);
    return files;
  }

  async readPublic(key: string): Promise<IPublicFile | null> {
    const body =
      (await this.read(join(this.address, key))) ??
      (await this.read(join(this.address, key, 'index.html')));
    return body === null ? null : { body, contentType: resolvePublishHeaders(key).contentType };
  }

  async breakPasses(): Promise<() => Promise<void>> {
    const folder = join(this.address, 'passes');
    await rm(folder, { recursive: true, force: true });
    // No file can be made in what is a file itself.
    await writeFile(folder, '');
    return () => rm(folder);
  }

  close(): Promise<void> {
    return Promise.resolve();
  }

  /** Collects the files of a folder. A writer at work makes and deletes folders of its own, so one may be gone when its turn comes. */
  private async collect(folder: string, files: Map<string, Uint8Array>): Promise<void> {
    const entries = await readdir(join(this.address, folder), { withFileTypes: true }).catch(
      (error: unknown) => {
        if (isMissing(error)) return [];
        throw error;
      },
    );
    for (const entry of entries) {
      const path = `${folder}${entry.name}`;
      if (entry.isDirectory()) {
        await this.collect(`${path}/`, files);
        continue;
      }
      const body = await this.read(join(this.address, path));
      if (body !== null) files.set(path, body);
    }
  }

  private async read(path: string): Promise<Uint8Array | null> {
    try {
      return await readFile(path);
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }
}

/** A bucket, handed out as a CDN does: by the key, with the media type it was stored with. */
export class S3PageStore implements IPageStore {
  constructor(
    readonly s3: S3Store,
    readonly address = pageBucket,
  ) {}

  /** Copies the bucket of another page into a store of its own. */
  static async copy({ s3 }: S3PageStore): Promise<S3PageStore> {
    const copy = await S3Store.open();
    for (const part of ['objects', 'etags', 'uploads', 'modifiedAt'] as const) {
      const target: Map<string, unknown> = copy.files[part];
      s3.files[part].forEach((value, key) => target.set(key, value));
    }
    return new S3PageStore(copy);
  }

  describeKey(owner: string): Record<string, string> {
    return this.s3.describeKey(owner);
  }

  readAll(): Promise<Map<string, Uint8Array>> {
    return Promise.resolve(this.s3.readBucket(this.address.slice('s3://'.length)));
  }

  readPublic(key: string): Promise<IPublicFile | null> {
    const file = this.s3.files.uploads.get(`${this.address.slice('s3://'.length)}/${key}`);
    return Promise.resolve(
      file === undefined ? null : { body: file.bytes, contentType: file.contentType },
    );
  }

  breakPasses(): Promise<() => Promise<void>> {
    return Promise.reject(new Error('Hold back a call of the store instead.'));
  }

  close(): Promise<void> {
    return this.s3.close();
  }
}

/**
 * The page's own address: it hands out the files of one store and knows no rule but the one of the hosting guide, that `/` is
 * `index.html`.
 */
export class PublicAddress {
  /** The store it shows; `null` when the address answers nothing. */
  store: IPageStore | null = null;
  private readonly server: Server;

  private constructor() {
    this.server = createServer((request, response) => {
      const { pathname } = new URL(request.url ?? '/', 'http://page.invalid');
      const key = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).slice(1);
      if (this.store === null) {
        response.destroy();
        return;
      }
      this.store.readPublic(key).then(
        (file) => {
          response.writeHead(file === null ? 404 : 200, {
            'Content-Type': file?.contentType ?? 'text/plain',
          });
          response.end(file?.body ?? '');
        },
        () => response.destroy(),
      );
    });
  }

  /** Opens it on a free port. */
  static async open(): Promise<PublicAddress> {
    const address = new PublicAddress();
    await new Promise<void>((resolve) => {
      address.server.listen(0, '127.0.0.1', resolve);
    });
    return address;
  }

  /** The address without a slash at its end, for `publicUrl`. */
  get url(): string {
    return `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  /** Stops it. */
  async close(): Promise<void> {
    await new Promise((resolve) => {
      this.server.close(resolve);
      this.server.closeAllConnections();
    });
  }
}
