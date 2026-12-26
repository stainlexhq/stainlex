import type { IDenoPins } from '@stainlex/monitor';

import type { IToolchainPackageLock } from '../../apps/action/tools/toolchain-lockfile.mjs';
import type { IPackedCli } from '../../apps/cli/tools/pack-cli.mjs';
import type { IPackageManifest } from './package-manifest.interface.ts';

/** One command of the seed: what runs, with which arguments, and where. */
export interface ISeedCommand {
  /** The executable. */
  readonly command: string;
  /** Its arguments. */
  readonly args: string[];
  /** The directory it runs in. */
  readonly cwd: string;
  /** Environment variables added to the calling process's. */
  readonly env?: ISeedEnvironment;
  /** `true` to start it through a shell, as a `.cmd` shim such as pnpm needs on Windows. */
  readonly shell?: boolean;
}

/** What `tools/seed-sdk-store.mjs` will do, decided without running anything. */
export interface ISeedPlan {
  /** The `readme` fixture, which is copied before it is built. */
  readonly fixtureDirectory: string;
  /** Where the build writes the generated SDK, inside the fixture copy. */
  readonly generatedOutputPath: string;
  /** A copy of the generated SDK outside the repository, where the install runs. */
  readonly sdkPath: string;
  /** Builds the fixture with the built CLI. */
  readonly buildCommand: ISeedCommand;
  /** Installs the SDK's dependencies with its own bootstrap, online. */
  readonly installCommand: ISeedCommand;
  /** The directory outside the repository where the MCP server's dependencies are installed. */
  readonly mcpServerPath: string;
  /** The `package.json` written there, from `mcpServerDependencies`. */
  readonly mcpServerPackageJson: string;
  /** The committed lockfile the MCP server's install is frozen against. */
  readonly mcpServerLockfile: string;
  /** Installs the MCP server's dependencies, online. */
  readonly mcpServerInstallCommand: ISeedCommand;
  /** The directory outside the repository where the packages of the server's Worker are installed. */
  readonly mcpWorkerPath: string;
  /** The `package.json` written there, from `mcpServerDependencies`. */
  readonly mcpWorkerPackageJson: string;
  /** The committed lockfile the Worker's install is frozen against. */
  readonly mcpWorkerLockfile: string;
  /** Installs the Worker's packages, online, and runs none of their scripts. */
  readonly mcpWorkerInstallCommand: ISeedCommand;
}

/** One dependency of a pnpm lockfile importer: the range it was resolved from and what it resolved to. */
export interface IPnpmLockedDependency {
  /** The range in the manifest, such as `1.32.3`. */
  readonly specifier: string;
  /** The resolved version, with any peer suffix. */
  readonly version: string;
}

/** One importer of a pnpm lockfile: a manifest and its locked dependencies. */
export interface IPnpmLockImporter {
  /** The locked dependencies by package name. */
  readonly dependencies: Readonly<Record<string, IPnpmLockedDependency>>;
  /** The locked development dependencies by package name, when there are any. */
  readonly devDependencies?: Readonly<Record<string, IPnpmLockedDependency>>;
}

/** One locked package: how pnpm fetches it. */
export interface IPnpmLockedPackage {
  /** Where the package comes from and its integrity hash. */
  readonly resolution: IPnpmLockResolution;
}

/** The `resolution` of a locked package. */
export interface IPnpmLockResolution {
  /** The tarball's integrity hash; absent for a non-registry source. */
  readonly integrity?: string;
}

/** The part of a pnpm lockfile the MCP server seed spec reads. */
export interface IPnpmLockfile {
  /** The importers by path; the seed's own manifest is `.`. */
  readonly importers: Readonly<Record<string, IPnpmLockImporter>>;
  /** The overrides the lockfile was resolved with: package name to version; absent when there are none. */
  readonly overrides?: Readonly<Record<string, string>>;
  /** The locked packages by `name@version`. */
  readonly packages?: Readonly<Record<string, IPnpmLockedPackage>>;
}

/** The `pnpm-workspace.yaml` settings the docs site seed renders. */
export interface IDocsSiteWorkspace {
  /** Minutes a release must be old before an install takes it. */
  readonly minimumReleaseAge: number;
  /** The trust policy, such as `no-downgrade`. */
  readonly trustPolicy: string;
  /** Version overrides: package name to version, or `-` to remove it. */
  readonly overrides: Readonly<Record<string, string>>;
}

/** Environment variables a seed command adds to the calling process's: name to value. */
export type ISeedEnvironment = Readonly<Record<string, string>>;

/** `tools/seeds/python-environment.json`: the uv variables that pin installs to the seeded interpreters. */
export interface IPythonEnvironmentFile {
  /** Variables whose value is a path relative to the repository root, such as `UV_PYTHON_INSTALL_DIR`. */
  readonly repositoryPaths: ISeedEnvironment;
  /** Variables taken as they are, such as `UV_PYTHON_PREFERENCE`. */
  readonly values: ISeedEnvironment;
}

/** The Go environment file's repository paths: `GOMODCACHE`, which the other Go paths are relative to, and any others. */
export interface IGoRepositoryPaths extends ISeedEnvironment {
  /** The repo-local module cache, relative to the repository root. */
  readonly GOMODCACHE: string;
}

/** `tools/seeds/go-environment.json`: the offline Go build's variables. */
export interface IGoEnvironmentFile {
  /** Variables whose value is a path relative to the repository root, such as `GOMODCACHE`. */
  readonly repositoryPaths: IGoRepositoryPaths;
  /** Variables whose value is a `file://` URL of a path relative to `GOMODCACHE`, `GOPROXY`. */
  readonly moduleCacheFileUrls: ISeedEnvironment;
  /** Variables taken as they are, such as `GOSUMDB`. */
  readonly values: ISeedEnvironment;
}

/** A parsed pin list and the cache key it hashes to. */
export interface ISeedPins {
  /** The pins, in file order. */
  readonly pins: string[];
  /** The SHA-256 of the sorted pins. */
  readonly cacheKey: string;
}

/** The machine a platform-specific seed runs on; the Node `process` values. */
export interface ISeedHost {
  /** The operating system, such as `win32` or `linux`. */
  readonly platform: string;
  /** The CPU architecture, such as `x64` or `arm64`. */
  readonly arch: string;
}

/** A file the seed writes before it runs its commands. */
export interface ISeedFile {
  /** Where it is written. */
  readonly path: string;
  /** What it holds. */
  readonly content: string;
}

/** One uv-managed Python the wheelhouse is seeded for. */
export interface IPythonInterpreter {
  /** The version uv installs and finds, such as `3.14`. */
  readonly version: string;
  /** The CPython ABI tag its compiled wheels carry, such as `cp314`. */
  readonly abiTag: string;
}

/** What `tools/seed-python-wheelhouse.mjs` will do, decided without running anything. */
export interface IPythonSeedPlan {
  /** The wheelhouse, `.cache/wheelhouse/`. */
  readonly wheelhouseDirectory: string;
  /** The repo-local `UV_PYTHON_INSTALL_DIR`, `.cache/uv-python/`. */
  readonly interpreterDirectory: string;
  /** The Pythons installed and downloaded for, lowest first. */
  readonly interpreters: readonly IPythonInterpreter[];
  /** The hash of the pins and the seed target; both caches are current when their markers hold it. */
  readonly cacheKey: string;
  /** One single-pin requirements file per pin, written before the downloads. */
  readonly requirementFiles: readonly ISeedFile[];
  /** Installs every interpreter into `interpreterDirectory`, online. */
  readonly interpreterInstallCommand: ISeedCommand;
  /** One hash-checked pip download per pin and interpreter, online. */
  readonly downloadCommands: readonly ISeedCommand[];
  /** The flags every offline `uv pip install` adds: wheelhouse only, hashes required. */
  readonly installFlags: readonly string[];
}

/** One Go parity baseline whose tests' modules the Go seed downloads. */
export interface IGoBaselineSeed {
  /** The baseline, as `tools/seeds/go-baselines.json` lists it. */
  readonly baseline: IBaselineTestsEntry;
  /** Its cached pinned tree, which the seed copies and runs `go mod download` in. */
  readonly directory: string;
  /** Its `go.mod` and `go.sum` pins, as `<fixture>:<path>:<sha256>`, which join the cache key. */
  readonly modulePins: readonly string[];
}

/** What `tools/seed-go-modules.mjs` will do, decided without running anything. */
export interface IGoSeedPlan {
  /** The repo-local `GOMODCACHE`, `.cache/gomod/`. */
  readonly moduleCacheDirectory: string;
  /** The hash of the pin list and the baselines' module-file pins; the cache is current when its marker holds this. */
  readonly cacheKey: string;
  /** The Go parity baselines whose tests' modules are seeded. */
  readonly baselines: readonly IGoBaselineSeed[];
  /** The `golang.org/toolchain@v0.0.1-go<version>.<os>-<arch>` pins seeded for this machine. */
  readonly toolchainModules: readonly string[];
  /** The hash of `toolchainModules`; they are current when the toolchain marker holds this. */
  readonly toolchainCacheKey: string;
  /** The `go.mod` of the scratch module the seed downloads. */
  readonly scratchGoMod: string;
  /** The environment of the online `go mod download`. */
  readonly downloadEnv: ISeedEnvironment;
  /** The environment of every offline Go command: the file-URL proxy, no sumdb, `-mod=mod`. */
  readonly offlineEnv: ISeedEnvironment;
}

/** What `tools/seed-pyright.mjs` will do, decided without running anything. */
export interface IPyrightSeedPlan {
  /** The cache, `.cache/pyright/`, which npm installs into. */
  readonly cacheDirectory: string;
  /** The hash of the pin list; the cache is current when its marker holds this. */
  readonly cacheKey: string;
  /** The pinned version, such as `1.1.399`, which `pyright --version` reports. */
  readonly version: string;
  /** The seeded pyright's entry point, `node_modules/pyright/index.js`, a Node script. */
  readonly entryPath: string;
  /** The one online `npm install` of the pinned package, run in the cache. */
  readonly installCommand: ISeedCommand;
}

/** The architectures whose optional platform binaries pnpm fetches, as pnpm's `supportedArchitectures`. */
export interface ISupportedArchitectures {
  /** Operating systems, such as `current` and `linux`. */
  readonly os: readonly string[];
  /** CPU architectures, such as `current` and `x64`. */
  readonly cpu: readonly string[];
  /** C libraries, such as `current` and `glibc`. */
  readonly libc: readonly string[];
}

/** One TypeScript parity baseline whose test toolchain the store is seeded with. */
export interface IBaselineTestsEntry {
  /** The fixture-matrix id, such as `hypeman-ts-22f83f9d`. */
  readonly fixture: string;
  /** Its `reference.json`, relative to the repository root, which pins the lockfile and jest config. */
  readonly referencePath: string;
  /** The cache its pinned tree is fetched into, relative to the repository root. */
  readonly cacheRoot: string;
  /** The command that fetches the pinned tree, named in a miss. */
  readonly fetchCommand: string;
  /**
   * The `package.json` to install from, only for a baseline that pins none (anthropic 0.85.0): every
   * specifier is a key of its pinned `yarn.lock`, so the install still takes the locked versions.
   */
  readonly packageManifest?: IPackageManifest;
  /** devDependencies this baseline's own tests import, allowed beside the shared toolchain for it alone. */
  readonly testImports?: readonly string[];
  /**
   * Why the seed leaves this baseline out, with the decision that rules it, for a baseline whose pinned
   * lockfile cannot be installed as pinned; absent for a baseline the seed installs.
   */
  readonly unseededBaselines?: string;
}

/** `tools/seeds/typescript-baseline-tests.json`: what `tools/seed-baseline-tests.mjs` seeds. */
export interface IBaselineTestsManifest {
  /** The devDependencies the baselines' test suites need (the jest toolchain and the suites' own imports); every other devDependency is left out. */
  readonly toolchain: readonly string[];
  /** Packages whose install script is denied (`allowBuilds: false`). */
  readonly deniedBuilds: readonly string[];
  /**
   * `name@version`s exempt from `trustPolicy` in the seed's scratch install only, appended to the workspace's
   * `trustPolicyExclude`; each one is a user decision recorded under D106.
   */
  readonly trustPolicyExclude: readonly string[];
  /** The architectures whose optional binaries are seeded, so CI's Linux runner finds them too. */
  readonly supportedArchitectures: ISupportedArchitectures;
  /** The baselines, in fixture-matrix order. */
  readonly baselines: readonly IBaselineTestsEntry[];
}

/** A baseline's pinned tree as the seed reads it. */
export interface IBaselineSource {
  /** The cached pinned tree. */
  readonly directory: string;
  /** `pnpm-lock.yaml` or `yarn.lock`. */
  readonly lockfileName: string;
  /** The lockfile's text. */
  readonly lockfile: string;
  /** The pinned `package.json`, or the manifest's for a baseline that pins none. */
  readonly packageManifest: IPackageManifest;
}

/** One baseline's test-toolchain install in a scratch directory, decided without running anything. */
export interface IBaselineTestInstallPlan {
  /** The pinned tree the plan was made from. */
  readonly source: IBaselineSource;
  /** The pruned `package.json`, the pinned lockfile and the scratch `pnpm-workspace.yaml`. */
  readonly files: readonly ISeedFile[];
  /**
   * Writes only the resolved `pnpm-lock.yaml`, fetching no package: `pnpm import` for a `yarn.lock`, or
   * `pnpm install --lockfile-only`. Offline, the install adds `--offline` and the import sets
   * `pnpm_config_offline`.
   */
  readonly resolveCommand: ISeedCommand;
  /** `pnpm install --frozen-lockfile --ignore-scripts` from that lockfile, with `--offline` offline. */
  readonly installCommand: ISeedCommand;
}

/** What `tools/seed-deno.mjs` will do, decided without running anything. */
export interface IDenoSeedPlan {
  /** The pinned Deno version. */
  readonly version: string;
  /** The zip's download URL for this machine. */
  readonly archiveUrl: string;
  /** The SHA-256 the downloaded zip must have. */
  readonly archiveSha256: string;
  /** Where the binary is placed, `.cache/deno/`. */
  readonly binaryDirectory: string;
  /** The seeded binary, `deno` or `deno.exe` under `binaryDirectory`. */
  readonly executablePath: string;
  /** The repo-local `DENO_DIR` the libraries are cached into, as `STAINLEX_DENO_DIR` names it. */
  readonly denoDirectory: string;
  /** The hash of the version, this platform's zip hash and the libraries; both directories are current when their markers hold it. */
  readonly cacheKey: string;
  /** The module importing every library, which `deno cache` resolves. */
  readonly moduleSource: string;
}

/** What `tools/seed-postman-converter.mjs` will do, decided without running anything. */
export interface IPostmanSeedPlan {
  /** The pinned directory holding `package.json` and `package-lock.json`. */
  readonly pinnedDirectory: string;
  /** Where the converter is installed, `.cache/postman-converter/`. */
  readonly converterDirectory: string;
  /** The SHA-256 of the pinned lock's bytes, which the marker holds exactly as `stainlex postman setup` writes it. */
  readonly cacheKey: string;
  /** The `npm ci` run inside `converterDirectory`. */
  readonly installCommand: ISeedCommand;
}

/** One Deno release zip the release-install seed keeps, as `.cache/deno-archive/<asset>`. */
export interface IReleaseInstallArchive {
  /** The zip's file name, such as `deno-x86_64-unknown-linux-gnu.zip`. */
  readonly asset: string;
  /** Where it is downloaded from. */
  readonly url: string;
  /** The SHA-256 it must have. */
  readonly sha256: string;
  /** Where it is kept. */
  readonly path: string;
}

/** One package of the pinned Deno lock, as the fake registry of the tarball test serves it (spike 1110). */
export interface IReleaseInstallRegistryPackage {
  /** The package name, such as `chai`. */
  readonly name: string;
  /** The locked version. */
  readonly version: string;
  /** The lock's tarball integrity (`sha512-` SRI) the tarball must have. */
  readonly integrity: string;
  /** The registry URL of the packument, `GET /<name>`. */
  readonly packumentUrl: string;
  /** Where the packument is kept, `.cache/deno-registry/<name>/packument.json`. */
  readonly packumentPath: string;
  /** The registry URL of the tarball, `GET /<name>/-/<basename>-<version>.tgz`, the URL Deno builds. */
  readonly tarballUrl: string;
  /** Where the tarball is kept, `.cache/deno-registry/<name>/-/<basename>-<version>.tgz`. */
  readonly tarballPath: string;
}

/** What `tools/seed-release-install.mjs` will do, decided without running anything. */
export interface IReleaseInstallSeedPlan {
  /** The npm cache the tarball's install fills, `.cache/npm-release/`. */
  readonly npmCacheDirectory: string;
  /** The Deno zips, `.cache/deno-archive/`. */
  readonly denoArchiveDirectory: string;
  /** The Deno script packages' packuments and tarballs, `.cache/deno-registry/`. */
  readonly denoRegistryDirectory: string;
  /** The zips kept: this host's and linux-x64's, once each. */
  readonly archives: readonly IReleaseInstallArchive[];
  /** Every package of the pinned lock. */
  readonly registryPackages: readonly IReleaseInstallRegistryPackage[];
  /** The hash of the shrinkwrap's integrity list, the Deno pins and the lock; all three directories are current when their markers hold it. */
  readonly cacheKey: string;
}

/** What `seedReleaseInstall` reaches outside this process for; the spec replaces each with a fake. */
export interface IReleaseInstallSeedDependencies {
  /** Downloads a URL's bytes. */
  readonly download: (url: string) => Promise<Buffer>;
  /** Packs the CLI into a directory, as `packCli` does. */
  readonly packCli: (outDirectory: string) => Promise<Pick<IPackedCli, 'packageDirectory'>>;
  /** Runs `npm ci` online in the packed package, filling the npm cache with exactly the shrinkwrapped tree. */
  readonly runInstall: (step: ISeedCommand) => void;
  /** The machine. */
  readonly host: ISeedHost;
  /** The Deno pins and lock. */
  readonly pins: IDenoPins;
  /** The shrinkwrap the published package ships, whose integrities the install is checked against. */
  readonly shrinkwrap: IToolchainPackageLock;
}

/** What `tools/seed-docs-site-cache.mjs` will do, decided without running anything. */
export interface IDocsSiteSeedPlan {
  /** The directory outside the repository where the docs site's dependencies are installed. */
  readonly sitePath: string;
  /** The `package.json` written there, from `docsSiteDependencies`. */
  readonly packageJson: string;
  /** The `pnpm-workspace.yaml` written there: the supply-chain settings and the overrides. */
  readonly workspaceYaml: string;
  /** The committed lockfile the install is frozen against. */
  readonly lockfile: string;
  /** Installs the dependencies, online. */
  readonly installCommand: ISeedCommand;
}
