import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  EnvService,
  stainlexVersion,
  ToolchainService,
} from '@stainlex/core';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import {
  ConfigBranchResolutionService,
  ConfigBranchService,
  ConflictResolutionService,
  ConflictReviewService,
  CustomCodeInvariantService,
  GeneratedBranchService,
  GeneratedCommitService,
  GitBranchService,
  GitRepositoryService,
  GithubGitHost,
  type IConfigBranchRequest,
  type IIntegratedTreeCheck,
  IntegrationChainService,
  MergeChainService,
  mergeGrammarSources,
} from '@stainlex/repo';

import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import type { IF37Build } from './interfaces/i-f37-build.js';
import type { IF37VettedTarget } from './interfaces/i-f37-vetted-target.js';
import type { IF37Regeneration } from './interfaces/i-f37-regeneration.js';
import type { IRemoteTipMove } from './interfaces/i-remote-tip-move.js';
import { recordedGit, runGit } from './m6-f37-suite-support.js';
import { F37TreeCheck } from './m6-f37-tree-check.js';

/** The git stainlex's services run, as `build --integrate` runs it: `git` from `PATH`. */
const gitExecutable = 'git';

/** Every bare remote an F37 scenario created, for acceptance 5's `receive.denyNonFastForwards` check. */
export const createdRemotes: string[] = [];

/** Every tip a regeneration moved on a bare remote, for acceptance 5's fast-forward check. */
export const remoteTipMoves: IRemoteTipMove[] = [];

/**
 * One SDK repository on F37's branch model (M6b task 570): a bare `origin` that refuses non-fast-forward
 * pushes, a clone whose checkout stays on `main`, and the merge chain `build --integrate` runs, with
 * its conflict review opened on the scripted GitHub API instead of the local host, and each merged
 * pick vetted by its language's type check (570-V).
 */
export class F37SdkRepository {
  /** Commits a build onto `generated`. */
  private readonly generatedCommits: GeneratedCommitService;

  /** Carries `generated` onto `next`: cherry-pick, AST merge, invariant, conflict review. */
  private readonly chain: IntegrationChainService;

  /** Builds and merges config branches, as `build --integrate --config-branch` does. */
  private readonly configBranches: ConfigBranchService;

  /**
   * @param remote - the bare `origin`.
   * @param clone - the clone the chain writes to.
   * @param api - the scripted GitHub API the review is opened on.
   * @param vetted - the target the clone holds, and its type check.
   */
  private constructor(
    readonly remote: string,
    readonly clone: string,
    readonly api: IScriptedGithubApi,
    private readonly vetted: IF37VettedTarget,
  ) {
    const git = new GitRepositoryService(recordedGit, gitExecutable);
    const branches = new GitBranchService(recordedGit, gitExecutable);
    const generatedBranchService = new GeneratedBranchService(recordedGit, gitExecutable);
    const host = new GithubGitHost({
      owner: 'acme',
      repository: 'acme-sdk',
      tokenInput: 'f37-token',
      environmentToken: undefined,
      apiBaseUrl: api.origin,
      uploadBaseUrl: api.origin,
    });
    this.generatedCommits = new GeneratedCommitService(git, generatedBranchService);
    const parts = {
      git,
      branches,
      generatedBranchService,
      mergeChain: new MergeChainService(git),
      invariant: new CustomCodeInvariantService(git),
      conflictReview: new ConflictReviewService(git, branches, host),
    };
    const astMerge = new ConflictResolutionService(
      mergeGrammarSources,
      new ToolchainService(new EnvService()),
      new ChildProcessService(new EnvService(), childProcessKillGraceMs),
    );
    this.chain = new IntegrationChainService(
      parts,
      new ConfigBranchResolutionService(parts, astMerge),
    );
    this.configBranches = new ConfigBranchService(parts, astMerge);
  }

  /**
   * Creates the remote and the clone: one empty first commit, on which `main`, `generated` and
   * `next` all start, pushed to `origin`.
   *
   * @param root - an empty directory for this scenario.
   * @param target - the target the clone holds.
   * @param treeCheck - the type check every merged pick passes.
   * @returns the repository.
   */
  static async create(
    root: string,
    target = 'typescript',
    treeCheck: IIntegratedTreeCheck = new F37TreeCheck(),
  ): Promise<F37SdkRepository> {
    const remote = join(root, 'remotes/acme/acme-sdk.git');
    const clone = join(root, 'clone');
    mkdirSync(remote, { recursive: true });
    mkdirSync(clone, { recursive: true });
    runGit(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
    runGit(remote, ['config', 'receive.denyNonFastForwards', 'true']);
    createdRemotes.push(remote);
    runGit(clone, ['init', '--quiet', '--initial-branch=main']);
    runGit(clone, ['commit', '--quiet', '--allow-empty', '-m', 'first']);
    runGit(clone, ['branch', 'generated']);
    runGit(clone, ['branch', 'next']);
    runGit(clone, ['remote', 'add', 'origin', remote]);
    runGit(clone, ['push', '--quiet', 'origin', 'main', 'generated', 'next']);
    const api = await startScriptedGithubApi();
    return new F37SdkRepository(remote, clone, api, { target, treeCheck });
  }

  /**
   * Writes one file in a directory, creating its parents.
   *
   * @param directory - the worktree.
   * @param path - the repo-relative path.
   * @param content - its text.
   */
  static writeFile(directory: string, path: string, content: string): void {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }

  /**
   * Reads one file of a worktree.
   *
   * @param directory - the worktree.
   * @param path - the repo-relative path.
   * @returns its text.
   */
  static readFile(directory: string, path: string): string {
    return readFileSync(join(directory, path), 'utf8');
  }

  /**
   * Commits a build on `generated` and integrates it onto `next` with `--push`, as one
   * `build --integrate --push` does after its build.
   *
   * @param build - the output tree and its hashes; `null` integrates without committing (a build
   *   that changed nothing, which still resumes from a merged review).
   * @param mergedConfigBranch - the config branch the run merges into `next` afterwards, if any.
   * @returns the generated commit, whether the integration held, and the diagnostics' codes.
   */
  async regenerate(
    build: IF37Build | null,
    mergedConfigBranch?: string,
  ): Promise<IF37Regeneration> {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const tipsBefore = this.readRemoteTips();
    const committedGenerated = await this.commitBuild(build, 'generated', collector);
    const isHeld = await this.chain.integrate(
      {
        repositoryPath: this.clone,
        target: this.vetted.target,
        integratedBranch: 'next',
        committedGenerated,
        isPushing: true,
        isResuming: false,
        mergedConfigBranch,
        treeCheck: this.vetted.treeCheck,
      },
      collector,
    );
    const isIntegrated =
      isHeld && mergedConfigBranch !== undefined
        ? await this.configBranches.mergeIntoParent(
            this.toConfigBranchRequest(mergedConfigBranch),
            { treeCheck: this.vetted.treeCheck, isPushing: true },
            collector,
          )
        : isHeld;
    this.recordTipMoves(tipsBefore);
    return { committedGenerated, isIntegrated, codes: collector.list().map(({ code }) => code) };
  }

  /**
   * Commits a build on `codegen/<B>` and integrates it onto `integrated/<B>`, as one
   * `build --integrate --config-branch <B>` does after its build.
   *
   * @param configBranch - `<B>`.
   * @param build - the output tree and its hashes; `null` integrates without committing.
   * @returns whether the custom code held.
   * @throws ConfigBranchConflictException when the build conflicts with custom code.
   */
  async buildConfigBranch(configBranch: string, build: IF37Build | null): Promise<boolean> {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const request = this.toConfigBranchRequest(configBranch);
    const { codegenBranch } = await this.configBranches.prepare(request);
    const committed = await this.commitBuild(build, codegenBranch, collector);
    return this.configBranches.integrate(request, committed, this.vetted.treeCheck, collector);
  }

  /**
   * Commits a build's tree onto a generated branch.
   *
   * @param build - the output tree and its hashes, or `null` for none.
   * @param branch - `generated`, or `codegen/<B>`.
   * @param collector - receives the commit's diagnostics.
   * @returns the commit, or `null` when nothing changed.
   */
  private async commitBuild(
    build: IF37Build | null,
    branch: string,
    collector: DiagnosticCollector,
  ): Promise<string | null> {
    if (build === null) {
      return null;
    }
    return this.generatedCommits.commit(
      {
        repositoryPath: this.clone,
        branch,
        treeDirectory: build.tree,
        target: this.vetted.target,
        keepFiles: [],
        scaffold: null,
        specHash: build.specHash,
        configHash: build.configHash,
        generatorVersion: stainlexVersion,
      },
      collector,
    );
  }

  /**
   * Names a config branch of `next`.
   *
   * @param configBranch - `<B>`.
   * @returns the request the config branch service takes.
   */
  private toConfigBranchRequest(configBranch: string): IConfigBranchRequest {
    return {
      repositoryPath: this.clone,
      target: this.vetted.target,
      configBranch,
      parentBranch: 'next',
    };
  }

  /**
   * Commits by hand on a branch of the clone, through a worktree, so the checkout stays on `main`.
   *
   * @param branch - the branch, for example `next`.
   * @param edit - writes the change into the worktree's directory.
   * @param message - the commit message.
   * @returns the new commit.
   */
  commitByHand(branch: string, edit: (worktree: string) => void, message: string): string {
    const worktree = join(dirname(this.clone), `hand-${branch.replaceAll('/', '-')}`);
    runGit(this.clone, ['worktree', 'add', '--quiet', worktree, branch]);
    edit(worktree);
    runGit(worktree, ['add', '--all']);
    runGit(worktree, ['commit', '--quiet', '-m', message]);
    const commit = runGit(worktree, ['rev-parse', 'HEAD']);
    runGit(this.clone, ['worktree', 'remove', worktree]);
    return commit;
  }

  /**
   * Runs git in the clone.
   *
   * @param args - the subcommand and its arguments.
   * @returns what it printed, trimmed.
   */
  git(args: readonly string[]): string {
    return runGit(this.clone, args);
  }

  /**
   * Stops the scripted API, failing when any request reached no route.
   *
   * @returns once it is stopped.
   */
  stop(): Promise<void> {
    return this.api.stop();
  }

  /**
   * Reads every branch tip `origin` holds.
   *
   * @returns each branch's tip, by name.
   */
  private readRemoteTips(): ReadonlyMap<string, string> {
    const rows = runGit(this.remote, [
      'for-each-ref',
      '--format=%(refname:lstrip=2) %(objectname)',
      'refs/heads',
    ]);
    return new Map(
      rows
        .split('\n')
        .filter((row) => row !== '')
        .map((row): [string, string] => [row.split(' ')[0] ?? '', row.split(' ')[1] ?? '']),
    );
  }

  /**
   * Records every branch `origin` held before a regeneration that now has another tip.
   *
   * @param tipsBefore - the tips before it.
   */
  private recordTipMoves(tipsBefore: ReadonlyMap<string, string>): void {
    const tipsAfter = this.readRemoteTips();
    for (const [branch, before] of tipsBefore) {
      const after = tipsAfter.get(branch);
      if (after !== undefined && after !== before) {
        remoteTipMoves.push({ remote: this.remote, branch, before, after });
      }
    }
  }
}
