import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import type { DiagnosticCollector } from '@stainlex/diagnostics';
import {
  ReleaseFileInvalidException,
  releaseConfigFileName,
  releaseManifestFileName,
  pythonProjectManifestPath,
  rootPackagePath,
} from '@stainlex/release';
import type { IOutputFile } from '@stainlex/writer-kit';

import { changelogPath } from '../constants/adoption-release-path.constant.js';
import type { IAdoptionReleasePathParts } from '../interfaces/i-adoption-release-path-parts.js';
import type { IReleasePathRequest } from '../interfaces/i-release-path-request.js';
import type { IReleaseTreeSource } from '../interfaces/i-release-tree-source.js';
import type { IVersionedFilesRequest } from '../interfaces/i-versioned-files-request.js';

/**
 * Writes the manifest version into T1's release-managed paths (repo adoption §4, M7 design §3.3
 * step 3), so that they do not differ from the integrated branch for a reason that is not drift.
 *
 * @remarks
 * - The version is the root package's (`.`) in `.release-please-manifest.json` at the integrated
 *   tip N0, which is what `next` releases from. Reading it at N0 rather than G0 is stainlex's
 *   reading of "so they do not differ from next", UNCONFIRMED.
 * - The release-managed paths, as repo adoption §4 lists them:
 *   - `.release-please-manifest.json` is N0's file, byte for byte;
 *   - each `extra-files` entry of N0's `release-please-config.json` that T1 holds is rewritten by
 *     F38's `ExtraFilesUpdaterService`, as release-please would; an entry T1 does not hold is left
 *     out, since there is nothing to version;
 *   - the files release-please bumps for the `release-type` with no `extra-files` entry (task
 *     597-S), which F38's release PR bumps by the same `ImplicitVersionFilesService`: for `node`
 *     the lock files, `samples/package.json` and `package.json`, for `python` `setup.cfg`,
 *     `setup.py`, `pyproject.toml`, the package `__init__.py` and every `version.py`, and for each
 *     type, `go` too, the file the SDK reports its version from when it has the marker. A file in both is bumped by the implicit update first and the entry's second, as
 *     the release PR does. Only tracked files are searched for `version.py`, as a release PR
 *     lists tracked files: those of G0's tree (`GitPathHistoryService.listFilesAt`), so an
 *     untracked directory such as `node_modules` or `.venv` is never bumped, and a `version.py`
 *     the regeneration adds that G0 does not track is left as generated;
 *   - `CHANGELOG.md` is never rewritten: T1 keeps G0's copy, when G0 has one.
 * - An `extra-files` entry that resolves outside the clone is refused (P5), by the release
 *   package when the config is read and again here against the clone.
 * - A `release-please-config.json` the release package refuses raises its own
 *   `ReleaseFileInvalidException`; its `Release/UnsupportedOption` findings are step 7's to report.
 * - Every git read is in the scratch clone; files are written only into its working tree.
 */
export class AdoptionReleasePathService {
  /**
   * @param parts - the git service, the release file readers and the version rewriter.
   */
  constructor(private readonly parts: IAdoptionReleasePathParts) {}

  /**
   * Writes the manifest version into T1.
   *
   * @param request - the scratch clone, its layout and the collector.
   * @returns the version written; `null` when N0 has no manifest or no root version, and then only
   *   G0's changelog is carried over.
   * @throws ReleaseFileInvalidException when N0's manifest or config is not one the release package reads.
   * @throws GitCommandFailedException when git cannot read the scratch clone.
   */
  async writeManifestVersion(request: IReleasePathRequest): Promise<string | null> {
    const { history, pathHistory } = this.parts.gitRepositoryService;
    const { repositoryPath, layout } = request;
    const [manifestText, configText, changelog, trackedFiles] = await Promise.all([
      history.readFileAt(repositoryPath, layout.integratedRef, releaseManifestFileName),
      history.readFileAt(repositoryPath, layout.integratedRef, releaseConfigFileName),
      history.readFileAt(repositoryPath, layout.generatedRef, changelogPath),
      pathHistory.listFilesAt(repositoryPath, layout.generatedRef),
    ]);
    if (changelog !== null) {
      await writeFile(join(repositoryPath, changelogPath), changelog);
    }
    return this.writeVersion(
      repositoryPath,
      { manifestText, configText, trackedFiles },
      request.collector,
    );
  }

  /**
   * Writes G0's own manifest version into the release-managed paths of each of the drift's two
   * comparison trees (coordinator ruling on task 621), so that release state is never counted as
   * generator drift: a version T1 took from N0 is set back to G0's on the T1 side, and the G0 side
   * is written the same way so the two are rewritten alike.
   *
   * @param request - the scratch clone and its layout; its collector is not used, because these
   *   writes repeat {@link writeManifestVersion}'s and their findings are its to report.
   * @param directories - the comparison trees, each a copy outside the clone's working tree.
   * @returns G0's version; `null` when G0 has no manifest or no root version, and then nothing
   *   is written, so a version difference stays drift.
   * @throws ReleaseFileInvalidException when G0's manifest or N0's config is not one the release
   *   package reads.
   * @throws GitCommandFailedException when git cannot read the scratch clone.
   */
  async writeGeneratedVersion(
    request: IReleasePathRequest,
    directories: readonly string[],
  ): Promise<string | null> {
    const { history, pathHistory } = this.parts.gitRepositoryService;
    const { repositoryPath, layout } = request;
    const [manifestText, configText, trackedFiles] = await Promise.all([
      history.readFileAt(repositoryPath, layout.generatedRef, releaseManifestFileName),
      history.readFileAt(repositoryPath, layout.integratedRef, releaseConfigFileName),
      pathHistory.listFilesAt(repositoryPath, layout.generatedRef),
    ]);
    let version: string | null = null;
    for (const directory of directories) {
      version = await this.writeVersion(
        directory,
        { manifestText, configText, trackedFiles },
        this.parts.createCollector(),
      );
    }
    return version;
  }

  /**
   * Writes a manifest and its root version into one tree's release-managed paths.
   *
   * @param directory - the tree.
   * @param source - the manifest and config to write from, and the tracked files.
   * @param collector - receives the version rewriter's findings.
   * @returns the root version written; `null` when there is no manifest or no root version.
   */
  private async writeVersion(
    directory: string,
    source: IReleaseTreeSource,
    collector: DiagnosticCollector,
  ): Promise<string | null> {
    const { manifestText, configText, trackedFiles } = source;
    if (manifestText === null) {
      return null;
    }
    const { releaseManifestService } = this.parts;
    const manifest = releaseManifestService.read(manifestText, releaseManifestFileName);
    const version = releaseManifestService.findVersion(manifest, rootPackagePath);
    await writeFile(join(directory, releaseManifestFileName), manifestText);
    if (version !== null && configText !== null) {
      await this.writeVersionedFiles(directory, { configText, version, trackedFiles }, collector);
    }
    return version;
  }

  /**
   * Rewrites the version in each implicit version file and `extra-files` entry a tree holds.
   *
   * @param directory - the tree.
   * @param request - N0's config, the version and the tracked files.
   * @param collector - receives the version rewriter's findings.
   * @returns once every file is written.
   */
  private async writeVersionedFiles(
    directory: string,
    request: IVersionedFilesRequest,
    collector: DiagnosticCollector,
  ): Promise<void> {
    const { configText, version } = request;
    const { releaseType, extraFiles } = this.parts.releaseConfigService.read(
      configText,
      releaseConfigFileName,
      this.parts.createCollector(),
    );
    const implicitFiles = await this.bumpImplicitFiles(directory, releaseType, request);
    const listedPaths = extraFiles.map((entry) => (typeof entry === 'string' ? entry : entry.path));
    for (const extraFile of extraFiles) {
      const entryPath = typeof extraFile === 'string' ? extraFile : extraFile.path;
      const path = this.resolveInsideClone(directory, entryPath);
      if (existsSync(path)) {
        const bumped = implicitFiles.find((file) => file.path === entryPath);
        const content = bumped?.content ?? (await readFile(path, 'utf8'));
        await writeFile(
          path,
          this.parts.extraFilesUpdaterService.update(extraFile, content, version, collector),
        );
      }
    }
    for (const file of implicitFiles.filter((candidate) => !listedPaths.includes(candidate.path))) {
      await writeFile(join(directory, file.path), file.content);
    }
  }

  /**
   * Bumps the files the release type bumps with no `extra-files` entry among those the tree holds.
   *
   * @param directory - the tree.
   * @param releaseType - the config's `release-type`.
   * @param request - the version and the tracked files `version.py` is searched for among.
   * @returns each such file whose content changes, bumped; nothing is written.
   * @throws ReleaseFileInvalidException when a JSON file among them is not a JSON object.
   */
  private async bumpImplicitFiles(
    directory: string,
    releaseType: string,
    request: IVersionedFilesRequest,
  ): Promise<IOutputFile[]> {
    const { implicitVersionFilesService } = this.parts;
    const pyprojectPath = join(directory, pythonProjectManifestPath);
    const candidatePaths = implicitVersionFilesService.listCandidatePaths(
      releaseType,
      existsSync(pyprojectPath) ? await readFile(pyprojectPath, 'utf8') : null,
      request.trackedFiles,
    );
    const supplied: IOutputFile[] = [];
    for (const candidatePath of candidatePaths) {
      const path = this.findPathInsideClone(directory, candidatePath);
      if (path !== null && existsSync(path)) {
        supplied.push({ path: candidatePath, content: await readFile(path, 'utf8') });
      }
    }
    return implicitVersionFilesService.update(releaseType, supplied, request.version);
  }

  /**
   * Resolves an `extra-files` entry against the scratch clone, refusing one that leaves it (P5): a
   * write there could reach the user's own repository beside the clone.
   *
   * @param clonePath - the scratch clone, whose working tree holds T1.
   * @param entry - the entry's path, relative to the repository.
   * @returns the absolute path inside the clone.
   * @throws ReleaseFileInvalidException naming the entry when it resolves outside the clone, or to
   *   the clone's directory itself.
   */
  private resolveInsideClone(clonePath: string, entry: string): string {
    const path = this.findPathInsideClone(clonePath, entry);
    if (path === null) {
      throw new ReleaseFileInvalidException(
        releaseConfigFileName,
        `the extra-files entry '${entry}' resolves outside the repository`,
      );
    }
    return path;
  }

  /**
   * Resolves a repository-relative path against the scratch clone.
   *
   * @param clonePath - the scratch clone, whose working tree holds T1.
   * @param entry - the path, relative to the repository.
   * @returns the absolute path inside the clone; `null` when it resolves outside it, or to the
   *   clone's directory itself.
   */
  private findPathInsideClone(clonePath: string, entry: string): string | null {
    const path = resolve(clonePath, entry);
    const fromClone = relative(clonePath, path);
    const isOutside =
      fromClone === '..' || fromClone.startsWith(`..${sep}`) || isAbsolute(fromClone);
    return isOutside || fromClone === '' ? null : path;
  }
}
