import { createHash } from 'node:crypto';
import { cp, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix, relative, sep } from 'node:path';

import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  configHashTrailerKey,
  examplesDirectory,
  generatedCommitText,
  generatedCommitTrailerKey,
  generatorTrailerKey,
  productionRemote,
  specHashTrailerKey,
} from '../constants/generated-commit.constant.js';
import { KeepFilePathInvalidException } from '../exceptions/keep-file-path-invalid.exception.js';
import type { IGeneratedCommitRequest } from '../interfaces/i-generated-commit-request.js';
import type { IGitCommitMessage } from '../interfaces/i-git-commit-message.js';
import type { IGitTrailer } from '../interfaces/i-git-trailer.js';
import type { IScaffoldCommit } from '../interfaces/i-scaffold-commit.js';
import type { GeneratedBranchService } from './generated-branch.service.js';
import type { GitRepositoryService } from './git-repository.service.js';

/**
 * A line that starts one of stainlex's own four trailers, in any case, because git compares trailer
 * keys without case.
 */
const stainlexTrailerLinePattern = new RegExp(
  `^\\s*(?:${[generatorTrailerKey, specHashTrailerKey, configHashTrailerKey, generatedCommitTrailerKey].join('|')})\\s*:`,
  'i',
);

/**
 * Makes the commit on the `generated` branch (F37): the generator's output, with the paths the user
 * keeps carried forward from the branch's previous tree, and trailers recording what it was built from.
 */
export class GeneratedCommitService {
  /**
   * @param git - reads the branch and makes the commit.
   * @param generatedBranchService - creates the branch from the remote's copy, or starts it.
   */
  constructor(
    private readonly git: GitRepositoryService,
    private readonly generatedBranchService: GeneratedBranchService,
  ) {}

  /**
   * Commits one build's output on the generated branch.
   *
   * @param request - the branch, the output, the keep_files and the trailer values.
   * @param collector - receives one `Repo/KeepFileKept` note per kept path the generator would have deleted or overwritten.
   * @returns the new commit, or `null` when the branch's tip already records the same spec hash,
   *   config hash and generator version (nothing is committed and no note is raised), or when the
   *   staged tree equals the tip's. The second is a documented no-op, not an empty commit: the tree's
   *   `.stats.yml` carries the hashes (D24), so changed hashes change the tree.
   * @throws KeepFilePathInvalidException when a `keep_files` path is absolute, climbs out with `..`
   *   or is inside `.git`.
   * @throws GitCommandFailedException when the branch is checked out or git cannot run.
   * @remarks
   * A branch that does not exist locally is first created from `origin`'s copy when there is one
   * (never moving an existing local branch, ON-39). With neither, this commit is the root of a new
   * branch: no previous tree, so nothing is carried forward, and nothing is compared with a tip.
   * Trailer values come only from the request, never from the clock (P3), so the same inputs give
   * the same commit. `examples/` and each scaffold path are protected like a `keep_files` path (F37,
   * M20 D222). A protected path that the previous tree lacks is not invented: the generator's own
   * output for it stays, so a scaffold file is committed the first time and kept after that. A
   * scaffold file is not committed at all while only the user's branch has it or its equivalent, and
   * one that this stainlex version no longer writes stays, because deleting it here would delete it
   * from the user's branch too.
   */
  async commit(
    request: IGeneratedCommitRequest,
    collector: DiagnosticCollector,
  ): Promise<string | null> {
    const protectedPaths = this.resolveProtectedPaths(
      request.keepFiles,
      request.scaffold?.scaffoldPaths ?? [],
    );
    const trailers = this.buildTrailers(request);
    const { repositoryPath, branch } = request;
    const hasBranch = await this.generatedBranchService.ensureLocalBranch(
      repositoryPath,
      branch,
      productionRemote,
    );
    if (hasBranch && (await this.tipRecordsSameInputs(request, trailers))) {
      return null;
    }
    const scratchRoot = await mkdtemp(join(tmpdir(), 'stainlex-generated-commit-'));
    try {
      if (hasBranch) {
        const tipRevision = `refs/heads/${branch}`;
        await this.git.archiveRevision(repositoryPath, tipRevision, join(scratchRoot, 'previous'));
      }
      await this.stageTree(request, protectedPaths, scratchRoot, collector);
      const message = { text: this.resolveMessageText(request.messageText), trailers };
      return await this.commitStagedTree(request, message, hasBranch, join(scratchRoot, 'staged'));
    } finally {
      await rm(scratchRoot, { recursive: true, force: true });
    }
  }

  /**
   * Commits the staged tree: on top of the branch's tip, or, when the branch does not exist, as the
   * root of a new one.
   *
   * @param request - names the repository and the branch.
   * @param message - the commit message and its trailers.
   * @param hasBranch - whether the branch exists.
   * @param stagedTree - the directory that becomes the commit's tree.
   * @returns the new commit, or `null` when the tree equals the tip's.
   */
  private async commitStagedTree(
    request: IGeneratedCommitRequest,
    message: IGitCommitMessage,
    hasBranch: boolean,
    stagedTree: string,
  ): Promise<string | null> {
    const { repositoryPath, branch } = request;
    return hasBranch
      ? this.git.commitTree(repositoryPath, branch, stagedTree, message)
      : this.generatedBranchService.commitRootTree(repositoryPath, branch, stagedTree, message);
  }

  /**
   * Tells whether the branch's tip already records exactly these three values.
   *
   * @param request - names the repository and the branch.
   * @param trailers - the trailers this build would write.
   * @returns whether every wanted trailer is on the tip with the same value.
   */
  private async tipRecordsSameInputs(
    request: IGeneratedCommitRequest,
    trailers: readonly IGitTrailer[],
  ): Promise<boolean> {
    const tipTrailers = await this.git.history.readTrailers(
      request.repositoryPath,
      `refs/heads/${request.branch}`,
    );
    return this.recordsSameInputs(tipTrailers, trailers);
  }

  /**
   * Copies the generator's output to `<scratchRoot>/staged`, then carries the protected paths
   * forward from the branch's previous tree, which the caller read into `<scratchRoot>/previous`
   * (absent for a new branch, so nothing is carried).
   *
   * @param request - the build's request.
   * @param protectedPaths - the validated keep_files, `examples/` and the scaffold paths.
   * @param scratchRoot - an empty directory this call may fill.
   * @param collector - receives one note per path carried forward.
   * @returns once `<scratchRoot>/staged` holds the commit's tree.
   */
  private async stageTree(
    request: IGeneratedCommitRequest,
    protectedPaths: readonly string[],
    scratchRoot: string,
    collector: DiagnosticCollector,
  ): Promise<void> {
    const previousTree = join(scratchRoot, 'previous');
    const stagedTree = join(scratchRoot, 'staged');
    await cp(request.treeDirectory, stagedTree, { recursive: true });
    if (request.scaffold !== null) {
      await this.leaveScaffoldToUser(previousTree, stagedTree, request.scaffold);
    }
    for (const path of protectedPaths) {
      if (await this.carryForward(previousTree, stagedTree, path)) {
        this.raiseKept(collector, request.target, path);
      }
    }
  }

  /**
   * Removes the scaffold files the user's branch has and the generated branch does not, and carries
   * forward every file outside the owned prefixes that this build no longer writes.
   *
   * @param previousTree - the branch's previous tree; absent for a new branch.
   * @param stagedTree - the generator's output, which becomes the commit's tree.
   * @param scaffold - the target's owned prefixes and scaffold files.
   */
  private async leaveScaffoldToUser(
    previousTree: string,
    stagedTree: string,
    { ownedPaths, userScaffoldPaths }: IScaffoldCommit,
  ): Promise<void> {
    const previousPaths = await this.listFiles(previousTree);
    for (const path of userScaffoldPaths.filter((path) => !previousPaths.includes(path))) {
      await rm(join(stagedTree, path), { force: true });
    }
    const stagedPaths = await this.listFiles(stagedTree);
    const droppedPaths = previousPaths.filter(
      (path) =>
        !stagedPaths.includes(path) && !ownedPaths.some((ownedPath) => path.startsWith(ownedPath)),
    );
    for (const path of droppedPaths) {
      await cp(join(previousTree, path), join(stagedTree, path), { recursive: true });
    }
  }

  /** Lists a tree's files, links included, as sorted POSIX paths; none for a missing tree. */
  private async listFiles(tree: string): Promise<readonly string[]> {
    const entries = await readdir(tree, { recursive: true, withFileTypes: true }).catch(() => []);
    return entries
      .filter((entry) => !entry.isDirectory())
      .map((entry) => relative(tree, join(entry.parentPath, entry.name)).split(sep).join('/'))
      .sort();
  }

  /**
   * Validates the keep_files paths and adds `examples/` and the scaffold paths.
   *
   * @param keepFiles - the paths as the config wrote them.
   * @param scaffoldPaths - the target's scaffold files, POSIX paths its writer already validated.
   * @returns the normalised, de-duplicated paths in sorted order.
   * @throws KeepFilePathInvalidException for a path that is not plain and repo-relative.
   */
  private resolveProtectedPaths(
    keepFiles: readonly string[],
    scaffoldPaths: readonly string[],
  ): readonly string[] {
    const normalised = keepFiles.map((keepFile) => {
      const path = posix.normalize(keepFile.replaceAll('\\', '/')).replace(/\/$/, '');
      const [firstSegment] = path.split('/');
      const isEscaping = path === '..' || path.startsWith('../') || path === '.';
      if (
        path.startsWith('/') ||
        /^[A-Za-z]:/.test(path) ||
        isEscaping ||
        firstSegment?.toLowerCase() === '.git'
      ) {
        throw new KeepFilePathInvalidException(keepFile);
      }
      return path;
    });
    return [...new Set([...normalised, examplesDirectory, ...scaffoldPaths])].sort();
  }

  /**
   * Builds the three trailers, in the order they are written.
   *
   * @param request - holds the generator version and the two hashes.
   * @returns the generator, spec hash and config hash trailers.
   */
  private buildTrailers(request: IGeneratedCommitRequest): readonly IGitTrailer[] {
    return [
      { key: generatorTrailerKey, value: request.generatorVersion },
      { key: specHashTrailerKey, value: request.specHash },
      { key: configHashTrailerKey, value: request.configHash },
    ];
  }

  /**
   * Picks the commit's text: the caller's, without any line that starts one of stainlex's own
   * trailers, or the fixed text.
   *
   * @param messageText - the caller's text, which a person may have edited; `undefined` for none.
   * @returns the text with trailing blank lines dropped; the fixed `generatedCommitText` when no text
   *   was given or nothing is left of it.
   * @remarks
   * The trailers are this service's and the merge chain's alone (F40, M6 task 590): a forged
   * `Stainlex-Generated-Commit` would be read as the integration base, and a forged set of the three
   * generator trailers would fool the identical-inputs check and the action's loop guard. So such a
   * line is dropped wherever it stands, and the real trailers are always appended after the text.
   */
  private resolveMessageText(messageText: string | undefined): string {
    const text = (messageText ?? '')
      .split('\n')
      .filter((line) => !stainlexTrailerLinePattern.test(line))
      .join('\n')
      .replace(/\s+$/, '');
    return text === '' ? generatedCommitText : text;
  }

  /**
   * Tells whether the tip already records exactly these three values.
   *
   * @param tipTrailers - the trailers on the branch's tip.
   * @param wanted - the trailers this build would write.
   * @returns whether every wanted trailer is on the tip with the same value.
   */
  private recordsSameInputs(
    tipTrailers: readonly IGitTrailer[],
    wanted: readonly IGitTrailer[],
  ): boolean {
    return wanted.every((trailer) =>
      tipTrailers.some((tip) => tip.key === trailer.key && tip.value === trailer.value),
    );
  }

  /**
   * Replaces what the generator wrote at a path with the previous tree's copy.
   *
   * @param previousTree - the branch's previous tree.
   * @param stagedTree - the generator's output, which becomes the commit's tree.
   * @param path - the protected path, a file or a directory.
   * @returns whether the previous tree had it and the generator's output was missing or different,
   *   so keeping it went against what the generator would have written (F4: would have deleted or
   *   overwritten). `false` when the previous tree lacks it or the generator wrote the same bytes.
   */
  private async carryForward(
    previousTree: string,
    stagedTree: string,
    path: string,
  ): Promise<boolean> {
    const previousPath = join(previousTree, path);
    const previousDigest = await this.digestPath(previousPath);
    if (previousDigest === null) {
      return false;
    }
    const stagedPath = join(stagedTree, path);
    const stagedDigest = await this.digestPath(stagedPath);
    await rm(stagedPath, { recursive: true, force: true });
    await cp(previousPath, stagedPath, { recursive: true });
    return stagedDigest !== previousDigest;
  }

  /**
   * Digests a file or a directory by its names and bytes.
   *
   * @param path - the file or directory.
   * @returns a digest that equals another's only when names and bytes equal, or `null` when
   *   nothing exists at the path.
   */
  private async digestPath(path: string): Promise<string | null> {
    const entry = await stat(path).catch(() => null);
    if (entry === null) {
      return null;
    }
    if (!entry.isDirectory()) {
      return createHash('sha256')
        .update(await readFile(path))
        .digest('hex');
    }
    const names = (await readdir(path)).sort();
    const digests = await Promise.all(names.map((name) => this.digestPath(join(path, name))));
    const pairs = names.map((name, index) => [name, digests[index]]);
    return createHash('sha256').update(JSON.stringify(pairs)).digest('hex');
  }

  /**
   * Raises the note that a path was kept.
   *
   * @param collector - receives the note.
   * @param target - the output kind the path belongs to.
   * @param path - the kept path.
   */
  private raiseKept(collector: DiagnosticCollector, target: string, path: string): void {
    collector.add({
      code: 'Repo/KeepFileKept',
      severity: DiagnosticSeverity.note,
      message: `Kept '${path}' from the previous generated commit: regeneration never deletes or overwrites it.`,
      location: { spec: null, config: null, surface: null },
      target,
      fix: null,
    });
  }
}
