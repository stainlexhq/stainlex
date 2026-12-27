import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

import type {
  IFakeNpmDist,
  IFakeNpmPackument,
  IFakeNpmPublishBody,
  IFakeNpmRegistry,
  IFakeNpmRegistryOptions,
  IFakeNpmVersion,
  IRegistryReply,
} from './interfaces/i-registry-fakes.js';
import { notFoundReply, startRegistryServer, toJsonReply } from './registry-fake-server.mts';

/** The status the real registry answers a publish of an existing version with. */
const conflictStatus = 403;

/** The status the real registry answers a new private package of an account without a paid plan with. */
const paymentRequiredStatus = 402;

/** Matches the dist-tags routes: `/-/package/<name>/dist-tags` and `.../dist-tags/<tag>`. */
const distTagsPattern = /^\/-\/package\/(?<name>.+)\/dist-tags(?:\/(?<tag>[^/]+))?$/;

/** Matches the route `npm access get status` asks: `/-/package/<name>/visibility`. */
const visibilityPattern = /^\/-\/package\/(?<name>.+)\/visibility$/;

type Packuments = Map<string, IFakeNpmPackument>;

/** The kept tarballs, by their path below the origin: `<name>/-/<basename>-<version>.tgz`. */
type Tarballs = Map<string, Buffer>;

/** Marks the versions of a publish body and keeps their tarballs; {@link acceptVersions} bound to a fake. */
type VersionAcceptor = (incoming: IFakeNpmPublishBody) => IFakeNpmPackument['versions'];

/** How a publish is judged and kept. */
interface IPublishRules {
  readonly accept: VersionAcceptor;
  readonly isPrivatePackageTaken: boolean;
}

/** Matches a tarball route, `/<name>/-/<file>.tgz`, the scoped name's `/` decoded or not. */
const tarballPattern = /^\/(?:@[^/]+\/)?[^/]+\/-\/[^/]+\.tgz$/;

/** The tar entry npm packs a package's shrinkwrap as. */
const shrinkwrapEntryName = 'package/npm-shrinkwrap.json';

/** The size of a tar block, and of an entry's header. */
const tarBlockSize = 512;

/**
 * Tells whether a gzipped tar holds the shrinkwrap, by walking its entry headers.
 *
 * @param tarball - the `.tgz` bytes `npm publish` attached.
 * @returns `true` when an entry is named `package/npm-shrinkwrap.json`.
 */
function holdsShrinkwrap(tarball: Buffer): boolean {
  const tar = gunzipSync(tarball);
  let offset = 0;
  while (offset + tarBlockSize <= tar.length && tar[offset] !== 0) {
    const nameField = tar.subarray(offset, offset + 100);
    const nameEnd = nameField.indexOf(0);
    const name = nameField.toString('utf8', 0, nameEnd === -1 ? nameField.length : nameEnd);
    if (name === shrinkwrapEntryName) {
      return true;
    }
    const size = Number.parseInt(tar.toString('ascii', offset + 124, offset + 136), 8);
    offset += tarBlockSize + Math.ceil(size / tarBlockSize) * tarBlockSize;
  }
  return false;
}

/**
 * Keeps each published version's tarball and marks the version as registry.npmjs.org does at publish:
 * `_hasShrinkwrap` from whether the tarball holds `npm-shrinkwrap.json` (npm honours a dependency's
 * shrinkwrap only when the packument says so), and a `dist` pointing at the kept bytes. The client's own
 * `dist` names a URL the real registry never serves (`<name>/-/<scope>/<name>-<version>.tgz`), so it is
 * replaced by `<origin>/<name>/-/<basename>-<version>.tgz` with the kept bytes' integrity and shasum.
 *
 * @param incoming - the PUT body, with its attached tarballs.
 * @param tarballs - where the tarballs are kept.
 * @param origin - the fake's origin, which `dist.tarball` points at.
 * @returns the versions, each flagged and, when its tarball was attached, with its `dist`.
 */
function acceptVersions(
  incoming: IFakeNpmPublishBody,
  tarballs: Tarballs,
  origin: string,
): IFakeNpmPackument['versions'] {
  const basename = incoming.name.slice(incoming.name.lastIndexOf('/') + 1);
  return Object.fromEntries(
    Object.entries(incoming.versions).map(([version, manifest]): [string, IFakeNpmVersion] => {
      // `npm publish` always attaches; a body without attachments keeps the versions unflagged.
      const attachment = Object.entries(incoming._attachments ?? {}).find(([fileName]) =>
        fileName.endsWith(`-${version}.tgz`),
      )?.[1];
      if (attachment === undefined) {
        return [version, { ...manifest, _hasShrinkwrap: false }];
      }
      const tarball = Buffer.from(attachment.data, 'base64');
      const path = `${incoming.name}/-/${basename}-${version}.tgz`;
      tarballs.set(path, tarball);
      const dist: IFakeNpmDist = {
        tarball: `${origin}/${path}`,
        integrity: `sha512-${createHash('sha512').update(tarball).digest('base64')}`,
        shasum: createHash('sha1').update(tarball).digest('hex'),
      };
      return [version, { ...manifest, _hasShrinkwrap: holdsShrinkwrap(tarball), dist }];
    }),
  );
}

/** Resolves who may see a package after a publish: as npm was told, else as before, else private for a scoped name. */
function resolveAccess(
  name: string,
  incoming: IFakeNpmPublishBody,
  held: IFakeNpmPackument | undefined,
): string {
  return incoming.access ?? held?.access ?? (name.startsWith('@') ? 'restricted' : 'public');
}

/**
 * Stores a published packument and its tarballs, refusing any version the registry already holds.
 *
 * @param packuments - what the registry holds.
 * @param name - the package name.
 * @param body - the published packument as JSON.
 * @param rules - marks the incoming versions and keeps their tarballs, called only when none is refused; and whether a new
 *   private package is stored rather than refused.
 * @returns `200`, `403` naming the repeated versions, or `402` for a new package with a scope that is not published
 *   publicly; nothing changes with the last two. A level the body names becomes the package's.
 */
function publish(
  packuments: Packuments,
  name: string,
  body: Buffer,
  { accept, isPrivatePackageTaken }: IPublishRules,
): IRegistryReply {
  const incoming = JSON.parse(body.toString('utf8')) as IFakeNpmPublishBody;
  const held = packuments.get(name);
  const repeated = Object.keys(incoming.versions).filter(
    (version) => held?.versions[version] !== undefined,
  );
  if (repeated.length > 0) {
    return toJsonReply(conflictStatus, {
      error: `You cannot publish over the previously published versions: ${repeated.join(', ')}.`,
    });
  }
  const access = resolveAccess(name, incoming, held);
  if (held === undefined && access !== 'public' && !isPrivatePackageTaken) {
    return toJsonReply(paymentRequiredStatus, {
      error: 'You must sign up for private packages',
    });
  }
  packuments.set(name, {
    name,
    access,
    versions: { ...held?.versions, ...accept(incoming) },
    'dist-tags': { ...held?.['dist-tags'], ...incoming['dist-tags'] },
  });
  return toJsonReply(200, { ok: true });
}

/**
 * Points a dist-tag at a published version.
 *
 * @param packuments - what the registry holds.
 * @param name - the package name.
 * @param tag - the tag.
 * @param body - the version, as a JSON string.
 * @returns `200`, or `404` when that version was never published.
 */
function moveTag(packuments: Packuments, name: string, tag: string, body: Buffer): IRegistryReply {
  const held = packuments.get(name);
  const version = JSON.parse(body.toString('utf8')) as string;
  if (held?.versions[version] === undefined) {
    return toJsonReply(404, { error: 'version not found' });
  }
  packuments.set(name, { ...held, 'dist-tags': { ...held['dist-tags'], [tag]: version } });
  return toJsonReply(200, { ok: true });
}

/**
 * Answers the dist-tags routes.
 *
 * @param packuments - what the registry holds.
 * @param route - the matched route's package name and optional tag.
 * @param method - the HTTP method.
 * @param body - the request body.
 * @returns the reply.
 */
function answerDistTags(
  packuments: Packuments,
  route: { name?: string; tag?: string },
  method: string,
  body: Buffer,
): IRegistryReply {
  const name = route.name ?? '';
  if (method === 'PUT' && route.tag !== undefined) {
    return moveTag(packuments, name, route.tag, body);
  }
  const tags = packuments.get(name)?.['dist-tags'];
  return tags === undefined ? notFoundReply : toJsonReply(200, tags);
}

/** Says whether a held package is public; `404` for one the registry does not hold. */
function answerVisibility(held: IFakeNpmPackument | undefined): IRegistryReply {
  return held === undefined
    ? notFoundReply
    : toJsonReply(200, { public: held.access !== 'restricted' });
}

/**
 * Answers a `GET` outside the dist-tags routes: a kept tarball, or a packument.
 *
 * @param packuments - what the registry holds.
 * @param tarballs - the kept tarballs.
 * @param path - the decoded request path.
 * @returns the tarball or the packument, or `404` when the registry holds neither.
 */
function answerGet(packuments: Packuments, tarballs: Tarballs, path: string): IRegistryReply {
  const visibilityRoute = visibilityPattern.exec(path)?.groups;
  if (visibilityRoute !== undefined) {
    return answerVisibility(packuments.get(visibilityRoute.name ?? ''));
  }
  if (tarballPattern.test(path)) {
    const tarball = tarballs.get(path.slice(1));
    return tarball === undefined
      ? notFoundReply
      : { status: 200, contentType: 'application/octet-stream', body: tarball };
  }
  const held = packuments.get(path.slice(1));
  return held === undefined ? notFoundReply : toJsonReply(200, held);
}

/** Reads the decoded path of a request target, without its query. */
function toPath(target: string): string {
  return decodeURIComponent(target.split('?')[0] ?? '');
}

/**
 * Starts the fake npm registry: the subset `npm publish`, `npm dist-tag` and `npm view` call.
 *
 * @param options - how it differs from npmjs; not at all unless given.
 * @returns the started fake.
 * @remarks
 * Served routes, as spike 554 settled them against npm 11.19.1:
 * - `PUT /<name>` publishes the packument in the body and keeps each attached tarball; each version is
 *   marked `_hasShrinkwrap` from whether its tarball holds `npm-shrinkwrap.json`, and its `dist` points at
 *   the kept bytes, as npmjs does. A version the registry already holds is refused with `403` and nothing
 *   changes, as the real registry does. A new package with a scope is refused with `402` unless the body's `access` is
 *   `public`, as npmjs does for an account without a paid plan (R81);
 * - `GET /<name>` is the packument, `404` before any publish. The full and the abbreviated
 *   (`application/vnd.npm.install-v1+json`) requests get the same document, flag and `dist` included;
 * - `GET /<name>/-/<basename>-<version>.tgz` is a kept tarball, `404` for any other file;
 * - `GET /-/package/<name>/visibility` says whether the package is public (`npm access get status`);
 * - `GET /-/package/<name>/dist-tags` lists the tags; `PUT .../dist-tags/<tag>` points one at a
 *   published version (`404` for an unpublished one).
 *
 * The `Authorization` header is recorded but not enforced.
 */
export async function startFakeNpmRegistry({
  isPrivatePackageTaken = false,
  isVisibilityHidden = false,
}: IFakeNpmRegistryOptions = {}): Promise<IFakeNpmRegistry> {
  const packuments: Packuments = new Map();
  const tarballs: Tarballs = new Map();
  const sentLevels: Array<string | null> = [];
  const failures = new Map<string, number>();
  const registry = await startRegistryServer((method, target, body) => {
    const path = toPath(target);
    const tagRoute = distTagsPattern.exec(path)?.groups;
    if (tagRoute !== undefined) {
      return answerDistTags(packuments, tagRoute, method, body);
    }
    const failure = failures.get(`${method} ${path}`);
    if (failure !== undefined) {
      failures.delete(`${method} ${path}`);
      return toJsonReply(failure, { error: 'planted failure' });
    }
    if (method === 'PUT') {
      sentLevels.push((JSON.parse(body.toString('utf8')) as IFakeNpmPublishBody).access ?? null);
      const accept: VersionAcceptor = (incoming) =>
        acceptVersions(incoming, tarballs, registry.origin);
      return publish(packuments, path.slice(1), body, { accept, isPrivatePackageTaken });
    }
    return isVisibilityHidden && visibilityPattern.test(path)
      ? notFoundReply
      : answerGet(packuments, tarballs, path);
  });
  return {
    ...registry,
    sentLevels,
    readPackument: (name) => packuments.get(name),
    restrictPackage: (name): void => {
      const held = packuments.get(name);
      if (held !== undefined) {
        packuments.set(name, { ...held, access: 'restricted' });
      }
    },
    failNext: (method, name, status): void => {
      failures.set(`${method} /${name}`, status);
    },
  };
}
