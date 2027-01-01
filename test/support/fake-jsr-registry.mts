import { gunzipSync } from 'node:zlib';

import type {
  IFakeJsrRegistry,
  IFakeJsrVersion,
  IRegistryReply,
} from './interfaces/i-registry-fakes.js';
import { startRegistryServer, toJsonReply } from './registry-fake-server.mts';

/** The size of a tar block: a header, and the unit a file's content is filled up to. */
const tarBlockSize = 512;

/** Matches the address of a package, and of one version of it. */
const packagePattern =
  /^\/api\/scopes\/(?<scope>[^/]+)\/packages\/(?<package>[^/]+)(?:\/versions\/(?<version>[^/]+))?$/;

/** JSR's answer for something it does not have. */
const notFound: IRegistryReply = toJsonReply(404, { code: 'notFound', message: 'Not found.' });

/**
 * Reads the files of a tar archive whose paths fit its plain headers.
 *
 * @param archive - the archive, no longer compressed.
 * @returns each file's text, by its path without a leading `./` or `/`.
 */
function readTarFiles(archive: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  const readField = (start: number, length: number): string =>
    archive.toString('utf8', start, start + length).replace(/\0.*$/su, '');
  for (let offset = 0; offset + tarBlockSize <= archive.length && archive[offset] !== 0;) {
    const size = Number.parseInt(readField(offset + 124, 12), 8);
    const start = offset + tarBlockSize;
    files.set(
      readField(offset, 100).replace(/^\.?\//u, ''),
      archive.toString('utf8', start, start + size),
    );
    offset = start + Math.ceil(size / tarBlockSize) * tarBlockSize;
  }
  return files;
}

/**
 * Starts the fake JSR registry: the routes `deno publish` asks with a token.
 *
 * @returns the started fake. `JSR_URL=<origin>/` points Deno at it.
 * @remarks
 * Served routes, as observed from Deno 2.9.8 on 2027-01-01:
 * - `GET /api/scopes/<scope>/packages/<name>/versions/<version>`: whether the version is there. Deno skips one that is;
 * - `GET /api/scopes/<scope>/packages/<name>`: every package exists, as its owner made it on jsr.io;
 * - `POST` to the version's address: the gzipped tar. A version that is there is refused, and nothing changes;
 * - `GET /api/publish_status/<id>`: done at once.
 *
 * The `Authorization` header is recorded but not enforced. Trusted publishing is not served: with it Deno also asks
 * GitHub and Sigstore.
 */
export async function startFakeJsrRegistry(): Promise<IFakeJsrRegistry> {
  const versions: IFakeJsrVersion[] = [];
  const registry = await startRegistryServer((method, target, body) => {
    const path = target.split('?')[0] ?? '';
    if (path.startsWith('/api/publish_status/')) {
      return toJsonReply(200, { id: '1', status: 'success', error: null });
    }
    const { scope, package: packageName, version } = packagePattern.exec(path)?.groups ?? {};
    if (scope === undefined || packageName === undefined) {
      return notFound;
    }
    const name = `@${scope}/${packageName}`;
    if (version === undefined) {
      return toJsonReply(200, { scope, name: packageName });
    }
    const isHeld = versions.some((held) => held.name === name && held.version === version);
    if (method !== 'POST') {
      return isHeld ? toJsonReply(200, { version }) : notFound;
    }
    if (isHeld) {
      return toJsonReply(409, { code: 'duplicateVersionPublish', message: 'Already published.' });
    }
    versions.push({ name, version, files: readTarFiles(gunzipSync(body)) });
    return toJsonReply(200, { id: '1', status: 'pending', error: null });
  });
  return { ...registry, versions };
}
