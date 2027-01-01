import { isJsonObject } from '@stainlex/config';
import type { IOutputFile } from '@stainlex/writer-kit';

import {
  goVersionPaths,
  mcpServerRegistryPath,
  mcpServerVersionPaths,
  nodeLockFilePaths,
  nodePackageManifestPath,
  nodeSamplesManifestPath,
  pythonMarkedVersionFileName,
  pythonModuleVersionPattern,
  pythonProjectManifestPath,
  pythonSetupPaths,
  pythonVersionFileName,
  setupCfgVersionPattern,
  setupPyVersionPattern,
  tomlNameLinePattern,
  typescriptVersionPath,
} from '../constants/implicit-version-files.constant.js';
import { poetryTablePattern, projectTablePattern } from '../constants/release-files.constant.js';
import type { IImplicitRewrite } from '../interfaces/i-implicit-rewrite.js';
import type { ExtraFilesUpdaterService } from './extra-files-updater.service.js';
import type { ReleaseJsonService } from './release-json.service.js';

/**
 * Bumps the files release-please's `python` and `node` strategies bump with no `extra-files` entry
 * (F38, task 597-Q), so a release PR of an adopted SDK with an unchanged config carries them.
 *
 * @remarks
 * Pinned at `ea20bc26`; citations are `src/<file>:<line>@ea20bc26`.
 * - **`node`** (`strategies/node.ts:29-92`): `package-lock.json` and `npm-shrinkwrap.json` (`version`,
 *   and `packages[""].version` for lockfile version 2 or 3, `updaters/node/package-lock-json.ts:39-50`),
 *   `samples/package.json` (the dependency on the package named in `package.json`, set to
 *   `^<version>`, `updaters/node/samples-package-json.ts:44-55`) and `package.json` (`version`,
 *   `updaters/node/package-json.ts:51-54`). The JSON is written back as release-please does
 *   (`ReleaseJsonService.rewriteBody`). The dependency updates of a `versionsMap` do nothing here:
 *   the map is empty for a single package (`strategies/base.ts:576-580`).
 *   The version files of the MCP server beside the SDK move too, which release-please does only when
 *   `extra-files` lists them (M9 task 757).
 * - **`python`** (`strategies/python.ts:52-157`): `setup.cfg`, `setup.py`, `pyproject.toml`,
 *   `<name>/__init__.py` and `src/<name>/__init__.py` for the project name and its `_` spelling, and
 *   every `version.py`. The pattern of each is the updater's (`constants`). `pyproject.toml`'s
 *   version is the `[project]` table's, else `[tool.poetry]`'s (`:87`, `updaters/python/pyproject-toml.ts:53-73`);
 *   a `dynamic` version is skipped there (`:56-62`).
 * - **The file an SDK reports its version from.** `src/version.ts` for `node`, every `_version.py` for
 *   `python`, `internal/version.go` and a CLI's `pkg/cmd/version.go` for `go`: bumped when it holds the
 *   `x-release-please-version` marker, as an `extra-files` entry bumps it, and left as it is when it
 *   does not. Stainlex's own: release-please does it only when `extra-files` lists the file.
 * - **Not written, UNCONFIRMED.** `replaceTomlValue`, the TOML edit (`util/toml-edit`), is not pinned,
 *   so the rewrite of `pyproject.toml` is the minimal one of `ExtraFilesUpdaterService` (task 597-P),
 *   and a file whose table has no `version = "..."` line is left as it is where release-please throws
 *   (`pyproject-toml.ts:64-66`). `changelog.json`'s updater is not pinned, so it is not bumped. A
 *   `python` project with no `pyproject.toml` name has the strategy's `component` as its name
 *   (`python.ts:88`), whose source is not pinned, so no package `__init__.py` is bumped. The
 *   `go` strategy is not pinned, so nothing of it is followed.
 * - **Absent files.** None is created (`createIfMissing: false`): a file the caller does not supply
 *   is skipped. Only a file whose content changes is returned.
 */
export class ImplicitVersionFilesService {
  /**
   * @param json - reads and writes the JSON layout.
   * @param extraFiles - rewrites the version of a TOML table, and on marked lines.
   */
  constructor(
    private readonly json: ReleaseJsonService,
    private readonly extraFiles: ExtraFilesUpdaterService,
  ) {}

  /**
   * Lists the paths the caller should read and supply for a release type.
   *
   * @param releaseType - the config's `release-type`.
   * @param pyprojectText - the content of `pyproject.toml`, or `null` when there is none; it names
   *   the package's `__init__.py` paths. Not read for `node`.
   * @param repositoryFiles - every file path in the repository; `version.py` is searched for in
   *   the whole repository (`strategies/python.ts:123-129`), and `_version.py` with it. Read for
   *   `python` only.
   * @returns the fixed paths, and for `python` the package `__init__.py` paths and every
   *   `version.py` and `_version.py`. Empty for an unknown release type.
   */
  listCandidatePaths(
    releaseType: string,
    pyprojectText: string | null,
    repositoryFiles: readonly string[],
  ): string[] {
    if (releaseType === 'node') {
      return [
        ...nodeLockFilePaths,
        nodeSamplesManifestPath,
        nodePackageManifestPath,
        ...mcpServerVersionPaths,
        mcpServerRegistryPath,
        typescriptVersionPath,
      ];
    }
    if (releaseType === 'go') {
      return [...goVersionPaths];
    }
    if (releaseType === 'python') {
      return [
        ...pythonSetupPaths,
        pythonProjectManifestPath,
        ...this.listPackageInitPaths(this.findPythonProjectName(pyprojectText)),
        ...this.listPathsNamed(pythonVersionFileName, repositoryFiles),
        ...this.listPathsNamed(pythonMarkedVersionFileName, repositoryFiles),
      ];
    }
    return [];
  }

  /**
   * Bumps the implicit files among those supplied.
   *
   * @param releaseType - the config's `release-type`.
   * @param files - the files read from the repository, by path.
   * @param version - the new version, without a `v`.
   * @returns each file the release type bumps that was supplied and whose content changes, in the
   *   strategy's order.
   * @throws ReleaseFileInvalidException when a JSON file is not a JSON object, as release-please
   *   fails on it.
   */
  update(releaseType: string, files: readonly IOutputFile[], version: string): IOutputFile[] {
    const contents = new Map(files.map((file) => [file.path, file.content]));
    return this.listRewrites(releaseType, files, version).flatMap(({ path, rewrite }) => {
      const current = contents.get(path);
      const content = current === undefined ? current : rewrite(current);
      return content === undefined || content === current ? [] : [{ path, content }];
    });
  }

  /** The strategy's rewrites, in its order, one per path (a path listed twice is rewritten once). */
  private listRewrites(
    releaseType: string,
    files: readonly IOutputFile[],
    version: string,
  ): IImplicitRewrite[] {
    let rewrites: IImplicitRewrite[] = [];
    if (releaseType === 'node') {
      rewrites = this.listNodeRewrites(files, version);
    } else if (releaseType === 'python') {
      rewrites = this.listPythonRewrites(files, version);
    } else if (releaseType === 'go') {
      rewrites = this.listMarkedRewrites(goVersionPaths, version);
    }
    return [...new Map(rewrites.map((entry) => [entry.path, entry])).values()];
  }

  /** The rewrites of files that are bumped on the lines release-please's marker names, and only there. */
  private listMarkedRewrites(paths: readonly string[], version: string): IImplicitRewrite[] {
    return paths.map((path) => ({
      path,
      rewrite: (content: string): string => this.extraFiles.replaceMarkedVersion(content, version),
    }));
  }

  private listNodeRewrites(files: readonly IOutputFile[], version: string): IImplicitRewrite[] {
    const packageName = this.findNodePackageName(files);
    return [
      ...nodeLockFilePaths.map((path) => ({
        path,
        rewrite: (content: string): string => this.rewriteLockFile(content, path, version),
      })),
      {
        path: nodeSamplesManifestPath,
        rewrite: (content: string): string =>
          this.rewriteSamplesManifest(content, packageName, version),
      },
      ...[nodePackageManifestPath, ...mcpServerVersionPaths].map((path) => ({
        path,
        rewrite: (content: string): string =>
          this.json.rewriteBody(content, { ...this.json.parseObject(content, path), version }),
      })),
      {
        path: mcpServerRegistryPath,
        rewrite: (content: string): string => this.rewriteRegistryEntry(content, version),
      },
      ...this.listMarkedRewrites([typescriptVersionPath], version),
    ];
  }

  /** Rewrites the two versions of the MCP server's entry for the MCP Registry: the server's and each package's. */
  private rewriteRegistryEntry(content: string, version: string): string {
    const entry = this.json.parseObject(content, mcpServerRegistryPath);
    const { packages } = entry;
    return this.json.rewriteBody(content, {
      ...entry,
      version,
      ...(Array.isArray(packages)
        ? { packages: packages.map((entryPackage: object) => ({ ...entryPackage, version })) }
        : {}),
    });
  }

  private listPythonRewrites(files: readonly IOutputFile[], version: string): IImplicitRewrite[] {
    const pyprojectText =
      files.find((file) => file.path === pythonProjectManifestPath)?.content ?? null;
    const [setupCfgPath, setupPyPath] = pythonSetupPaths;
    const replaceIn = (path: string, pattern: RegExp): IImplicitRewrite => ({
      path,
      rewrite: (content: string): string =>
        content.replace(
          pattern,
          (_match: string, before: string, after: unknown) =>
            `${before}${version}${typeof after === 'string' ? after : ''}`,
        ),
    });
    const paths = files.map((file) => file.path);
    return [
      replaceIn(setupCfgPath ?? '', setupCfgVersionPattern),
      replaceIn(setupPyPath ?? '', setupPyVersionPattern),
      {
        path: pythonProjectManifestPath,
        rewrite: (content: string): string => this.rewritePyproject(content, version),
      },
      ...[
        ...this.listPackageInitPaths(this.findPythonProjectName(pyprojectText)),
        ...this.listPathsNamed(pythonVersionFileName, paths),
      ].map((path) => replaceIn(path, pythonModuleVersionPattern)),
      ...this.listMarkedRewrites(this.listPathsNamed(pythonMarkedVersionFileName, paths), version),
    ];
  }

  /** Every path whose file name is `fileName`, at the root or in any directory. */
  private listPathsNamed(fileName: string, paths: readonly string[]): string[] {
    return paths.filter((path) => path === fileName || path.endsWith(`/${fileName}`));
  }

  /** Sets `version` in a lock file, and `packages[""].version` for lockfile version 2 or 3. */
  private rewriteLockFile(content: string, path: string, version: string): string {
    const root = this.json.parseObject(content, path);
    const { packages } = root;
    const rootPackage = isJsonObject(packages) ? packages[''] : undefined;
    const isLockfileV2OrV3 = root.lockfileVersion === 2 || root.lockfileVersion === 3;
    if (isLockfileV2OrV3 && isJsonObject(packages) && isJsonObject(rootPackage)) {
      return this.json.rewriteBody(content, {
        ...root,
        version,
        packages: { ...packages, '': { ...rootPackage, version } },
      });
    }
    return this.json.rewriteBody(content, { ...root, version });
  }

  /** Points the package's dependency in `samples/package.json` at the new version. */
  private rewriteSamplesManifest(content: string, packageName: string, version: string): string {
    const root = this.json.parseObject(content, nodeSamplesManifestPath);
    const { dependencies } = root;
    const hasDependency = isJsonObject(dependencies) && Boolean(dependencies[packageName]);
    if (!isJsonObject(dependencies) || !hasDependency) {
      return content;
    }
    return this.json.rewriteBody(content, {
      ...root,
      dependencies: { ...dependencies, [packageName]: `^${version}` },
    });
  }

  /** Sets the version of the `[project]` table, else the `[tool.poetry]` table. */
  private rewritePyproject(content: string, version: string): string {
    const tablePattern = content.split('\n').some((line) => projectTablePattern.test(line))
      ? projectTablePattern
      : poetryTablePattern;
    return this.extraFiles.replaceTomlTableVersion(content, tablePattern, version) ?? content;
  }

  /** The `name` of `pyproject.toml`'s `[project]` table, else its `[tool.poetry]` table. */
  private findPythonProjectName(pyprojectText: string | null): string | null {
    const lines = (pyprojectText ?? '').split('\n');
    const tableStart = [projectTablePattern, poetryTablePattern]
      .map((pattern) => lines.findIndex((line) => pattern.test(line)))
      .find((index) => index !== -1);
    if (tableStart === undefined) {
      return null;
    }
    const body = lines.slice(tableStart + 1);
    const tableEnd = body.findIndex((line) => line.trimStart().startsWith('['));
    const table = tableEnd === -1 ? body : body.slice(0, tableEnd);
    return (
      table
        .map((line) => tomlNameLinePattern.exec(line)?.groups)
        .map((groups) => groups?.name ?? groups?.literalName)
        .find((name) => name !== undefined) ?? null
    );
  }

  /** `<name>/__init__.py` and `src/<name>/__init__.py` for the name and its `_` spelling. */
  private listPackageInitPaths(name: string | null): string[] {
    if (name === null) {
      return [];
    }
    return [name, name.replace(/-/g, '_')].flatMap((packageName) => [
      `${packageName}/__init__.py`,
      `src/${packageName}/__init__.py`,
    ]);
  }

  /** The `name` in the supplied `package.json`; `''` when it has none, which no dependency matches. */
  private findNodePackageName(files: readonly IOutputFile[]): string {
    const manifest = files.find((file) => file.path === nodePackageManifestPath);
    if (manifest === undefined) {
      return '';
    }
    const { name } = this.json.parseObject(manifest.content, nodePackageManifestPath);
    return typeof name === 'string' ? name : '';
  }
}
