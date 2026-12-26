/** A POSIX path, relative to a built SDK's root, mapped to the SHA-256 hex digest of its bytes. */
export type IFileHashes = Readonly<Record<string, string>>;

/** What one built SDK tree hashes to, overall and file by file. */
export interface ITreeManifest {
  /** SHA-256 over the sorted `(path, bytes)` pairs, as `hashTree` computes it. */
  readonly treeHash: string;
  /** The per-file digests, so a divergence can name the file. */
  readonly files: IFileHashes;
}

/** A fixture's name mapped to the manifest of the SDK built from it. */
export type IFixtureManifests = Readonly<Record<string, ITreeManifest>>;

/**
 * The document `tools/hash-build-output.mjs` writes as `determinism-<os>.json`.
 *
 * Nothing in it is machine-specific: no absolute path, timestamp or operating-system name.
 */
export interface IDeterminismManifest {
  /** One entry per fixture, in a fixed order. */
  readonly fixtures: IFixtureManifests;
}

/** How one path of one fixture differs between two manifests. */
export type IManifestDivergenceKind = 'different' | 'missing-in-first' | 'missing-in-second';

/** One diverging or missing path (or a whole missing fixture, whose `path` is empty). */
export interface IManifestDivergence {
  /** The fixture the path belongs to. */
  readonly fixture: string;
  /** The POSIX path inside the built SDK; empty when the whole fixture is absent on one side. */
  readonly path: string;
  /** What differs. */
  readonly kind: IManifestDivergenceKind;
  /** The path's digest in the first manifest, or null when it is absent there. */
  readonly firstHash: string | null;
  /** The path's digest in the second manifest, or null when it is absent there. */
  readonly secondHash: string | null;
}

/** A fixture to build: its manifest key and the directory it is copied from. */
export interface IFixtureSource {
  /** The key in the manifest, such as `acme/m0` or `conformance/basic`. */
  readonly name: string;
  /** The absolute source directory. */
  readonly directory: string;
  /**
   * The one target built (`build --target`) beside its {@link dependencyTargets}, so a fixture that enables other targets, such as a
   * conformance fixture's `go`, still writes exactly one SDK to hash. `postman` runs
   * `postman generate` instead and hashes the collection and environment files it writes.
   */
  readonly target: string;
  /** The targets its checks need built in the same run, in the order they are built: `go` for the CLI. */
  readonly dependencyTargets: readonly string[];
  /**
   * For the `init` fixture, the one spec file in `directory` that is copied and given to `stainlex init`
   * before the build; null for a fixture that carries its own config.
   */
  readonly initSpecFileName: string | null;
  /**
   * For a `postman` fixture whose directory holds more than one spec, the one spec file passed as
   * `--spec`; null to discover it.
   */
  readonly postmanSpecFileName: string | null;
  /**
   * The directory of the spec the fixture's workspace file names as `../../../openapi/<directory name>/`, copied to
   * that place beside the scratch copy. Absent for a fixture that holds its own spec.
   */
  readonly specDirectory?: string;
}

/** What a finished child process left behind, reduced to what the build check reads. */
export interface IChildOutcome {
  /** The exit status, or null when the process was killed or never started. */
  readonly status: number | null;
  /** The signal that ended it, such as `SIGTERM` after a timeout, or null. */
  readonly signal: string | null;
  /** The spawn error's message (timeout, ENOBUFS, ENOENT), or null. */
  readonly errorMessage: string | null;
  /** Everything it wrote to stdout; empty when none was captured. */
  readonly stdout: string;
  /** Everything it wrote to stderr; empty when none was captured. */
  readonly stderr: string;
}
