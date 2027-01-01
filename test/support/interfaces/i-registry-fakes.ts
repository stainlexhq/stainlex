/**
 * The shapes the registry fakes (npm, PyPI, Go proxy) answer with and record. Every fake listens on
 * `127.0.0.1` only (M6 task 583, shaped by spike 554).
 */

/** One request a fake received. */
export interface IRecordedRegistryRequest {
  /** The HTTP method. */
  readonly method: string;
  /** The request target as sent: the path and any query. */
  readonly path: string;
  /** The `Authorization` header, or `null` when the client sent none. It is recorded, never enforced. */
  readonly authorization: string | null;
}

/** What a fake's router answers one request with. */
export interface IRegistryReply {
  /** The HTTP status. */
  readonly status: number;
  /** The `Content-Type`. */
  readonly contentType: string;
  /** The body. */
  readonly body: string | Buffer;
  /** The `Location` header of a redirect; absent on any other reply. */
  readonly location?: string;
}

/** A started fake: its origin, its request log and its stop function. */
export interface IFakeRegistry {
  /** `http://127.0.0.1:<port>`, with no trailing slash. */
  readonly origin: string;
  /** Every request received so far, in arrival order. */
  readonly requests: readonly IRecordedRegistryRequest[];
  /**
   * Stops listening and drops open connections.
   *
   * @returns resolves once the port is released.
   */
  stop(): Promise<void>;
}

/** One version of an npm package, as the `versions` map of a packument holds it. */
export interface IFakeNpmVersion {
  readonly name: string;
  readonly version: string;
  /** Whether the published tarball holds `npm-shrinkwrap.json`; the registry sets it at publish, never the npm client. */
  readonly _hasShrinkwrap?: boolean;
  /** Where the version's tarball is served and what it hashes to; the registry sets it at publish. */
  readonly dist?: IFakeNpmDist;
}

/** A published version's `dist`, as registry.npmjs.org rewrites it at publish. */
export interface IFakeNpmDist {
  /** The tarball's URL on the fake: `<origin>/<name>/-/<basename>-<version>.tgz`. */
  readonly tarball: string;
  /** The kept tarball's `sha512-` SRI integrity. */
  readonly integrity: string;
  /** The kept tarball's SHA-1, lower-case hex. */
  readonly shasum: string;
}

/** One tarball `npm publish` attaches to the packument it PUTs. */
export interface IFakeNpmAttachment {
  /** The tarball, base64 encoded. */
  readonly data: string;
}

/** The packument `npm publish` PUTs: the packument and the tarballs, named `<basename>-<version>.tgz`. */
export interface IFakeNpmPublishBody extends IFakeNpmPackument {
  /** The attached tarballs by file name; `npm publish` always attaches, another client may not. */
  readonly _attachments?: Readonly<Record<string, IFakeNpmAttachment>>;
}

/** The slice of an npm packument the fake stores and serves. */
export interface IFakeNpmPackument {
  readonly name: string;
  readonly versions: Readonly<Record<string, IFakeNpmVersion>>;
  readonly 'dist-tags': Readonly<Record<string, string>>;
  /** Who may see the package. In a publish body it is the level npm was told, or `null` for none. */
  readonly access?: string | null;
}

/** How a fake npm registry differs from npmjs, as a company's own registry can. */
export interface IFakeNpmRegistryOptions {
  /** Whether it stores a new private package, which npmjs does for a paid plan only. */
  readonly isPrivatePackageTaken?: boolean;
  /** Whether it lacks the route `npm access get status` asks. */
  readonly isVisibilityHidden?: boolean;
}

/** The fake npm registry. */
export interface IFakeNpmRegistry extends IFakeRegistry {
  /** The access level each publish named, refused ones included, in arrival order; `null` for none. */
  readonly sentLevels: ReadonlyArray<string | null>;
  /**
   * Reads what the registry holds for a package.
   *
   * @param name - the package name, scope included.
   * @returns its packument, or `undefined` when nothing was published under that name.
   */
  readPackument(name: string): IFakeNpmPackument | undefined;

  /**
   * Makes a published package private, as `npm access set status=private` does.
   *
   * @param name - the package name, scope included.
   */
  restrictPackage(name: string): void;

  /**
   * Answers the next request for a package's document with a failure, once; the one after it is answered as usual.
   *
   * @param method - `GET` for the next `npm view`, `PUT` for the next publish.
   * @param name - the package name, scope included.
   * @param status - the HTTP status, such as `503` or `401`.
   */
  failNext(method: 'GET' | 'PUT', name: string, status: number): void;
}

/** One file uploaded to the fake PyPI index. */
export interface IFakePypiFile {
  /** The project name as the uploader wrote it. */
  readonly name: string;
  /** The version the upload declared. */
  readonly version: string;
  /** The file name, for example `widget-1.0.0-py3-none-any.whl`. */
  readonly fileName: string;
  /** The SHA-256 the uploader declared, lower-case hex. */
  readonly sha256: string;
  /** The file's bytes. */
  readonly content: Buffer;
}

/** The fake PyPI upload endpoint and PEP 503 index. */
export interface IFakePypiIndex extends IFakeRegistry {
  /** The `--publish-url` for `uv publish` or twine: `<origin>/legacy/`. */
  readonly publishUrl: string;
  /** The `--index-url` for pip: `<origin>/simple/`. */
  readonly indexUrl: string;
  /** Every file accepted, in upload order. */
  readonly files: readonly IFakePypiFile[];
}

/** One version published to the fake JSR registry. */
export interface IFakeJsrVersion {
  /** The package, `@scope/name`. */
  readonly name: string;
  /** The version the address named. */
  readonly version: string;
  /** The text of each file of the upload, by its path in the package. */
  readonly files: ReadonlyMap<string, string>;
}

/** The fake JSR registry. */
export interface IFakeJsrRegistry extends IFakeRegistry {
  /** Every version accepted, in upload order. */
  readonly versions: readonly IFakeJsrVersion[];
}

/** One module version to put into the fake Go proxy from a git tag. */
export interface IGoProxyFromTagRequest {
  /** A git repository whose root holds `go.mod`, with `tag` in it. */
  readonly repositoryDirectory: string;
  /** The module path `go.mod` declares. Lower-case: the proxy protocol's `!` escaping is not done. */
  readonly modulePath: string;
  /** The tag naming the version, for example `v1.0.0`. */
  readonly tag: string;
}

/** The fake Go module proxy: a directory in the proxy layout, served over HTTP. */
export interface IFakeGoProxy extends IFakeRegistry {
  /** The `GOPROXY` value: the origin. */
  readonly proxyUrl: string;
}

/** How {@link runTool} runs one tool. */
export interface IToolRunOptions {
  /** The tool's working directory. */
  readonly cwd: string;
  /** Variables set on top of the inherited environment, or of the few every child needs when isolated. */
  readonly environment?: Readonly<Record<string, string>>;
  /** Whether the child gets only `environment` and the few variables every child needs; true for every `git` call. */
  readonly isIsolated?: boolean;
}
