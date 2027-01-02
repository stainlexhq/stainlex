import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import type { IActionModeOutcome } from '../../apps/action/src/interfaces/i-action-mode-outcome.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { readCustomCode } from './adoption-custom-code.js';
import {
  buildBaseline,
  readManifestVersion,
  readPinnedInputs,
  writeReleasedVersion,
} from './adoption-regeneration-baseline.js';
import { commitAll, git, spawnGit } from './adoption-regeneration-git.js';
import { writeBranches } from './adoption-regeneration-layout.js';
import { AdoptionRegenerationRunner } from './adoption-regeneration-runner.js';
import { readOverlayAnchors } from './adoption-spec-patches.js';
import { AdoptionBaseline } from './enums/adoption-baseline.enum.js';
import type { IAdoptionCliRun } from './interfaces/i-adoption-cli-run.js';
import type { IAdoptionInputs } from './interfaces/i-adoption-inputs.js';
import type { IAdoptionRegenerationFixture } from './interfaces/i-adoption-regeneration-fixture.js';
import type { ICustomCodeSource } from './interfaces/i-custom-code-source.js';
import type { IReviewResolution } from './interfaces/i-review-resolution.js';
import { repositoryRoot } from './parity-run-support.js';

/** The branches a conflict review opens with (F37). */
const reviewHead = 'generated--merge-conflict';
const reviewBase = 'integrated--merge-conflict';

/**
 * One adoption fixture's constructed repository for task 641: G0 on `generated`, N0 on `next` with
 * the custom code and the customer's release files, a bare mirror that refuses non-fast-forward
 * pushes, and the scripted GitHub API as the forge. It runs the real `stainlex adopt --push` in
 * process through `CliProgramService`, and M6's `build --integrate --push` chain through the action's
 * `build` mode, whose GitHub review host opens each conflict review as a pull request (ruling G3).
 *
 * @remarks
 * - **G0 is constructed** (labelled): stainlex's own build of the pinned spec and config at the
 *   manifest's version, as if Stainless's last output were stainlex's. What a real adoption of the pinned
 *   tree does is measured apart (see the fixture's `pinnedTreeRefusals`).
 * - The mirror sits at `remotes/<owner>/<repo>.git`, so its path ends in the target's
 *   `production_repo`, as adopt's push check and `build --integrate`'s clone check require.
 * - Every git command here runs with an isolated environment and `core.autocrlf=false`.
 */

/**
 * One adoption fixture's constructed repository for task 641: G0 on `generated`, N0 on `next` with
 * the custom code and the customer's release files, a bare mirror that refuses non-fast-forward
 * pushes, and the scripted GitHub API as the forge. It runs the real `stainlex adopt --push` in
 * process through `CliProgramService`, and M6's `build --integrate --push` chain through the action's
 * `build` mode, whose GitHub review host opens each conflict review as a pull request (ruling G3).
 *
 * @remarks
 * - **G0 is constructed** (labelled): stainlex's own build of the pinned spec and config at the
 *   manifest's version, as if Stainless's last output were stainlex's. What a real adoption of the pinned
 *   tree does is measured apart (see the fixture's `pinnedTreeRefusals`).
 * - The mirror sits at `remotes/<owner>/<repo>.git`, so its path ends in the target's
 *   `production_repo`, as adopt's push check and `build --integrate`'s clone check require.
 * - Every git command here runs with an isolated environment and `core.autocrlf=false`.
 */
export class AdoptionRegenerationRepository {
  /** The working clone: adopt's source repository and `build --integrate`'s output path. */
  readonly workingPath: string;
  /** The bare mirror, the clone's `origin`. */
  readonly mirrorPath: string;
  /** G0 and N0, on the mirror before adoption. */
  before: [string, string] = ['', ''];
  /** The anchor texts the overlay's generated-line edits find. */
  readonly overlayAnchors: Pick<ICustomCodeSource, 'anchorDescription' | 'anchorOperationPath'>;

  private readonly owner: string;
  private readonly repo: string;
  private readonly runner: AdoptionRegenerationRunner;

  /**
   * @param root - the fixture's scratch directory.
   * @param fixture - the fixture.
   * @param api - the scripted GitHub API, the forge.
   * @param versionedPaths - the paths of G0 that carry the manifest's version.
   */
  private constructor(
    private readonly root: string,
    private readonly fixture: IAdoptionRegenerationFixture,
    private readonly api: IScriptedGithubApi,
    readonly versionedPaths: readonly string[],
  ) {
    [this.owner = '', this.repo = ''] = fixture.productionRepo.split('/');
    this.workingPath = join(root, this.owner, this.repo);
    this.mirrorPath = join(root, 'remotes', this.owner, `${this.repo}.git`);
    this.overlayAnchors = readOverlayAnchors(readPinnedInputs(fixture));
    this.runner = new AdoptionRegenerationRunner(
      {
        root,
        workingPath: this.workingPath,
        mirrorPath: this.mirrorPath,
        fixture,
        overlayAnchors: this.overlayAnchors,
      },
      api,
    );
  }

  /**
   * Builds G0, writes N0 and the mirror, and makes each pull request's head follow the mirror.
   *
   * @param root - the fixture's scratch directory, recreated.
   * @param fixture - the fixture.
   * @param api - the scripted GitHub API.
   * @param baseline - what G0 is.
   * @returns the repository, before adoption.
   */
  static async create(
    root: string,
    fixture: IAdoptionRegenerationFixture,
    api: IScriptedGithubApi,
    baseline: AdoptionBaseline,
  ): Promise<AdoptionRegenerationRepository> {
    rmSync(root, { recursive: true, force: true });
    mkdirSync(join(root, 'start'), { recursive: true });
    const inputs = readPinnedInputs(fixture);
    const pinnedTree = join(repositoryRoot, fixture.pinnedTree);
    let g0Tree = pinnedTree;
    let versionedPaths: string[] = [];
    if (baseline === AdoptionBaseline.constructed) {
      g0Tree = await buildBaseline(join(root, 'baseline'), inputs, fixture);
      versionedPaths = writeReleasedVersion(g0Tree, pinnedTree, readManifestVersion(pinnedTree));
    }
    const repository = new AdoptionRegenerationRepository(root, fixture, api, versionedPaths);
    repository.before = writeBranches(
      {
        root,
        workingPath: repository.workingPath,
        mirrorPath: repository.mirrorPath,
        fixture,
        overlayAnchors: repository.overlayAnchors,
      },
      g0Tree,
    );
    api.trackBranchTips((branch) => repository.readMirrorTip(branch) ?? '0'.repeat(40));
    return repository;
  }

  /**
   * Runs `stainlex adopt <clone> --push` for real with the pinned inputs, whichever G0 is.
   *
   * @returns the run.
   */
  adopt(): Promise<IAdoptionCliRun> {
    return this.runner.adopt();
  }

  /**
   * Merges the adoption pull request the way GitHub does with a fast-forward: the mirror's `next`
   * moves to N1, the forge marks it merged, and the clone's local branches follow the mirror, its
   * checkout detached so `build --integrate` moves no checked-out branch.
   *
   * @param pullNumber - the adoption pull request.
   */
  mergeAdoption(pullNumber: number): void {
    const n1 = this.gitMirror(['rev-parse', 'refs/heads/stainlex/adopt']);
    this.gitMirror(['update-ref', 'refs/heads/next', n1, this.before[1]]);
    this.api.mergePull(this.owner, this.repo, pullNumber, n1);
    this.gitWorking(['fetch', '--quiet', 'origin']);
    this.gitWorking(['checkout', '--quiet', '--detach']);
    for (const branch of ['generated', 'next']) {
      this.gitWorking(['branch', '--force', branch, `origin/${branch}`]);
    }
  }

  /**
   * Makes the release branch the customer's repository already has: `main` at the release commit N0
   * (tagged with the manifest's version), where the release PR lands. The pinned trees carry no
   * branches, so this is part of the constructed layout.
   *
   * @param branch - the release branch.
   */
  createReleaseBranch(branch: string): void {
    this.gitMirror(['update-ref', `refs/heads/${branch}`, this.before[1]]);
    this.gitWorking(['fetch', '--quiet', 'origin']);
  }

  /**
   * Commits an empty commit as the customer on `next` and pushes it fast-forward, as a merged
   * change does; the release PR reads only its message.
   *
   * @param message - the Conventional Commit message.
   */
  commitToNext(message: string): void {
    this.gitWorking(['checkout', '--quiet', 'next']);
    commitAll(this.workingPath, message);
    this.gitWorking(['push', '--quiet', 'origin', 'next']);
    this.gitWorking(['checkout', '--quiet', '--detach']);
  }

  /**
   * Merges a release PR's head into the release branch with a merge commit, as GitHub's merge
   * button does, marks its pull request merged on the forge, and deletes its head branch, as
   * GitHub's auto-delete does.
   *
   * @param head - the release PR's head branch.
   * @param releaseBranch - the branch it merges into.
   * @returns the merge commit.
   * @throws Error when the forge holds no open pull request from `head`.
   */
  mergeReleasePull(head: string, releaseBranch: string): string {
    const pull = this.listPulls().find((each) => each.state === 'open' && each.head.ref === head);
    if (pull === undefined) {
      throw new Error(`no open pull request from ${head}`);
    }
    this.gitWorking(['fetch', '--quiet', 'origin']);
    this.gitWorking(['checkout', '--quiet', '-B', releaseBranch, `origin/${releaseBranch}`]);
    this.gitWorking(['merge', '--quiet', '--no-ff', '-m', 'Merge release', `origin/${head}`]);
    this.gitWorking(['push', '--quiet', 'origin', releaseBranch]);
    const merge = this.gitWorking(['rev-parse', 'HEAD']);
    this.gitWorking(['checkout', '--quiet', '--detach']);
    this.api.mergePull(this.owner, this.repo, pull.number, merge);
    this.gitMirror(['update-ref', '-d', `refs/heads/${head}`]);
    this.gitWorking(['fetch', '--quiet', '--prune', 'origin']);
    return merge;
  }

  /**
   * Runs M6's `build --integrate --push` on the clone from a spec and config, through the action's
   * `build` mode.
   *
   * @param inputs - the spec and config the build reads.
   * @returns the build's diagnostics and its failure, if any.
   */
  integrate(inputs: IAdoptionInputs): Promise<IActionModeOutcome> {
    return this.runner.integrate(inputs);
  }

  /**
   * Resolves an open conflict review as a human keeping the custom side does: in a fresh clone of
   * the mirror, merges the review's head into its base with `-X ours` (every conflicting hunk keeps
   * the integrated side, every other generated change lands), pushes the base fast-forward, and
   * marks the review's pull request on the forge merged.
   *
   * @param regeneration - the regeneration that opened it, which names the scratch clone.
   * @param excludedPaths - the paths the custom-code comparison leaves out.
   * @returns the resolved paths and the custom code the human kept in them.
   * @throws Error when the forge holds no open pull request for the review.
   */
  resolveReview(regeneration: number, excludedPaths: readonly string[]): IReviewResolution {
    const reviewPath = join(this.root, `review-${String(regeneration)}`);
    rmSync(reviewPath, { recursive: true, force: true });
    git(this.root, ['clone', '--quiet', '--branch', reviewBase, this.mirrorPath, reviewPath]);
    const base = git(reviewPath, ['merge-base', 'HEAD', `origin/${reviewHead}`]);
    const ours = git(reviewPath, ['diff', '--name-only', base, 'HEAD']).split('\n');
    const theirs = git(reviewPath, ['diff', '--name-only', base, `origin/${reviewHead}`]);
    const resolved = theirs.split('\n').filter((path) => path !== '' && ours.includes(path));
    git(reviewPath, [
      'merge',
      '--quiet',
      '--no-ff',
      '--no-edit',
      '-X',
      'ours',
      `origin/${reviewHead}`,
    ]);
    git(reviewPath, ['push', '--quiet', 'origin', reviewBase]);
    const pull = this.listPulls().find(
      ({ state, head }) => state === 'open' && head.ref === reviewHead,
    );
    if (pull === undefined) {
      throw new Error(`no open pull request from ${reviewHead}`);
    }
    this.api.mergePull(this.owner, this.repo, pull.number, git(reviewPath, ['rev-parse', 'HEAD']));
    const keptCustomCode = readCustomCode(
      reviewPath,
      `origin/${reviewHead}`,
      'HEAD',
      excludedPaths,
    ).filter(({ path }) => resolved.includes(path));
    return { resolvedPaths: resolved, keptCustomCode };
  }

  /**
   * Tells whether the mirror holds a conflict review's branch pair.
   *
   * @returns whether both `generated--merge-conflict` and `integrated--merge-conflict` exist.
   */
  hasReviewBranches(): boolean {
    return this.readMirrorTip(reviewHead) !== null && this.readMirrorTip(reviewBase) !== null;
  }

  /**
   * Lists the forge's pull requests for the repository.
   *
   * @returns them, in the order opened.
   */
  listPulls(): ReturnType<IScriptedGithubApi['listPulls']> {
    return this.api.listPulls(this.owner, this.repo);
  }

  /**
   * Reads a branch's tip on the mirror.
   *
   * @param branch - the branch.
   * @returns its commit, or `null` when the mirror has no such branch.
   */
  readMirrorTip(branch: string): string | null {
    const child = spawnGit(this.mirrorPath, [
      'rev-parse',
      '--verify',
      '--quiet',
      `refs/heads/${branch}`,
    ]);
    return child.status === 0 ? child.stdout.trim() : null;
  }

  /**
   * Tells whether one commit is an ancestor of another on the mirror: a fast-forward move.
   *
   * @param ancestor - the older tip.
   * @param descendant - the newer tip.
   * @returns whether it is.
   */
  isAncestor(ancestor: string, descendant: string): boolean {
    return (
      spawnGit(this.mirrorPath, ['merge-base', '--is-ancestor', ancestor, descendant]).status === 0
    );
  }

  /**
   * Runs git on the mirror.
   *
   * @param args - the subcommand and its arguments.
   * @returns stdout, trimmed.
   */
  gitMirror(args: readonly string[]): string {
    return git(this.mirrorPath, args);
  }

  /**
   * Runs git in the working clone.
   *
   * @param args - the subcommand and its arguments.
   * @returns stdout, trimmed.
   */
  private gitWorking(args: readonly string[]): string {
    return git(this.workingPath, args);
  }
}
