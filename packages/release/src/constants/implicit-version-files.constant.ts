import { mcpServerPackageDirectory } from '@stainlex/sdk-model';

/**
 * The files release-please bumps for a `release-type`, with no `extra-files` entry, as the pinned
 * strategies list them (task 597-Q; `src/strategies/python.ts` and `node.ts` at `ea20bc26`, cited
 * as `<file>:<line>@ea20bc26`). The updaters are pinned too, so each pattern below is theirs.
 */

/** The lock files `Node` bumps (`strategies/node.ts:36-46@ea20bc26`). */
export const nodeLockFilePaths: readonly string[] = ['package-lock.json', 'npm-shrinkwrap.json'];

/** The sample manifest `Node` points at the package (`strategies/node.ts:48-55@ea20bc26`). */
export const nodeSamplesManifestPath = 'samples/package.json';

/** The manifest whose `version` `Node` sets (`strategies/node.ts:67-74@ea20bc26`). */
export const nodePackageManifestPath = 'package.json';

/**
 * The files that carry the version of the MCP server beside a TypeScript SDK: its `package.json` and its MCPB manifest.
 * They move with the SDK's (M9 task 757), also when `extra-files` does not list them, since the server is published with
 * the SDK and depends on exactly its version. Stainlex's own: release-please needs the entries.
 */
export const mcpServerVersionPaths: readonly string[] = ['package.json', 'manifest.json'].map(
  (name) => `${mcpServerPackageDirectory}/${name}`,
);

/** The server's entry for the MCP Registry, which holds the version twice: its own and its npm package's (M9 task 774). */
export const mcpServerRegistryPath = `${mcpServerPackageDirectory}/server.json`;

/**
 * The file a TypeScript SDK reports its version from. It and the three below move when they hold release-please's
 * marker, also when `extra-files` does not list them. Stainlex's own, since it writes no release config for a new SDK:
 * release-please needs the entries.
 */
export const typescriptVersionPath = 'src/version.ts';

/** The files a Go SDK and a generated CLI report their version from. */
export const goVersionPaths: readonly string[] = ['internal/version.go', 'pkg/cmd/version.go'];

/** The name of the file a Python SDK reports its version from, in its package's directory. */
export const pythonMarkedVersionFileName = '_version.py';

/** `Python`'s `setup.cfg` and `setup.py` (`strategies/python.ts:68-82@ea20bc26`). */
export const pythonSetupPaths: readonly string[] = ['setup.cfg', 'setup.py'];

/** `Python`'s `pyproject.toml` (`strategies/python.ts:84-104@ea20bc26`). */
export const pythonProjectManifestPath = 'pyproject.toml';

/** The file name `Python` searches the repository for (`strategies/python.ts:123-138@ea20bc26`). */
export const pythonVersionFileName = 'version.py';

/**
 * `SetupCfg`'s pattern (`updaters/python/setup-cfg.ts:27-30@ea20bc26`): the first `version =` line
 * whose value is `X.Y.Z` with an optional `-word`, which is all of a value like `1.2.3-rc`.
 */
export const setupCfgVersionPattern = /(version ?= ?)\d+\.\d+\.\d+(?:-\w+)?/;

/**
 * `SetupPy`'s pattern (`updaters/python/setup-py.ts:27-30@ea20bc26`): `version =` and a quoted
 * `X.Y.Z` with an optional `-word`.
 */
export const setupPyVersionPattern = /(version ?= ?["'])\d+\.\d+\.\d+(?:-\w+)?(["'])/;

/**
 * `PythonFileWithVersion`'s pattern (`updaters/python/python-file-with-version.ts:27-30@ea20bc26`),
 * for a package's `__init__.py` and every `version.py`: `__version__ =` and a quoted `X.Y.Z` with
 * an optional `-word`.
 */
export const pythonModuleVersionPattern = /(__version__ ?= ?["'])\d+\.\d+\.\d+(?:-\w+)?(["'])/;

/** A `name = "…"` or `name = '…'` line of a `pyproject.toml` table. */
export const tomlNameLinePattern = /^\s*name\s*=\s*(?:"(?<name>[^"]*)"|'(?<literalName>[^']*)')/;
