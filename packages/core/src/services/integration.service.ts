import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type ISkippableTargetConfig,
  resolveProductionRepo,
  resolveReleaseBranch,
} from '@stainlex/config';
import { type DiagnosticCollector, DomainException } from '@stainlex/diagnostics';
import {
  ConfigBranchRefusedException,
  generatedBranch,
  type IConfigBranchNames,
  type IConfigBranchRequest,
  type IIntegratedTreeCheck,
  type IntegrationChainService,
  type IProductionCloneRequest,
} from '@stainlex/repo';

import type { ICommitMessageSource } from '../interfaces/i-commit-message-source.js';
import type { IIntegrationClone } from '../interfaces/i-integration-clone.js';
import type { IIntegrationFlags } from '../interfaces/i-integration-flags.js';
import type { IIntegrationParts } from '../interfaces/i-integration-parts.js';
import type { IIntegrationRun } from '../interfaces/i-integration-run.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import type { ITargetsOutcome } from '../interfaces/i-targets-outcome.js';
import type { IOwnedTargetOutput } from '../interfaces/i-owned-target-output.js';
import type { IWrittenTarget } from '../interfaces/i-written-target.js';
import { readTargetBlock } from './target-block.function.js';

/**
 * `build --integrate` (F37): builds each target into a scratch directory, commits the result onto
 * the clone's `generated` branch, carries the queued generated commits onto the integrated branch
 * (`IntegrationChainService`: pause, resume, cherry-pick, the custom-code invariant, the conflict
 * review), and pushes when asked.
 *
 * @remarks
 * - This is the D37 change in one place. A plain `build` replaces the output path and refuses one
 *   that holds `.git`; with `--integrate` the output path must be a clone of the target's
 *   `production_repo`, and the build never writes there. `generated` moves through a scratch
 *   `git worktree`, so the clone's checkout, index and every other branch stay as they were, and
 *   the integrated branch only ever receives cherry-picks and fast-forwards (P5).
 * - Every clone, and its integrated branch, is checked before anything is built, so a wrong one
 *   writes nothing.
 * - A target whose checks pass is committed even when a later target fails; the failure is
 *   reported beside it, as in a plain build. A commit that fails stops the rest, and the targets
 *   not committed are reported as not written.
 * - The scratch root is removed on every path.
 * - Under `--config-branch <B>` (569-W) each target commits onto `codegen/<B>` and
 *   `ConfigBranchService` carries it onto `integrated/<B>` with the same resolver, post-merge
 *   vetting and invariant; `generated` and the integrated branch do not move, and nothing is
 *   pushed unless `isPushingConfigBranch` asks for the config branch's own three. Stainlex-own,
 *   UNCONFIRMED against Stainless.
 */
export class IntegrationService {
  /**
   * @param parts - the target build, the clone check, the commit, git and the version.
   */
  constructor(private readonly parts: IIntegrationParts) {}

  /**
   * Builds and checks the targets in a scratch directory and commits each onto `generated`.
   *
   * @param buildInputs - the write-targets stage's inputs, whose output paths are the clones.
   * @param flags - `--push`: push the branches that moved to `origin` after each target,
   *   fast-forward only; `--resume`: a conflict review still open fails the run; `reviewHost`: the
   *   forge that holds the conflict review, else the local host; and what supplies the text each
   *   target's generated commit carries, asked once the targets are built; `configBranch`: the
   *   config branch to build onto instead of the integrated branch (569-W);
   *   `isPushingConfigBranch`: push that config branch's own branches; `mergedConfigBranch`:
   *   the config branch merged into each integrated branch once it is integrated (F37, F40).
   * @param collector - receives the build's findings, one `Repo/KeepFileKept` note per kept path,
   *   and the merge chain's `Repo/*` diagnostics.
   * @returns the targets committed, reported at their clone's path; the targets not written; and the
   *   deliberate failure that stopped the run, if any. A target whose output is identical to
   *   `generated`'s tip counts as written and commits nothing; one whose custom-code invariant
   *   failed (its branches reset) counts as not written.
   * @throws Error for an internal fault, which is not a deliberate failure.
   */
  async integrate(
    buildInputs: ITargetBuildInputs,
    flags: IIntegrationFlags,
    collector: DiagnosticCollector,
  ): Promise<ITargetsOutcome> {
    // The real path: Jest reads an SDK under it, so under a Windows short name (`RUNNER~1`) a class loads twice.
    const scratchRoot = await realpath(await mkdtemp(join(tmpdir(), 'stainlex-integrate-')));
    try {
      const integrationChainService = this.parts.createIntegrationChainService(flags.reviewHost);
      const clones = await this.prepareClones(
        buildInputs,
        scratchRoot.replaceAll('\\', '/'),
        integrationChainService,
        flags,
      );
      const inputs = await this.parts.dependencyReleaseService.applyReleases(buildInputs, clones);
      const built = await this.parts.targetBuildService.buildTargets(
        { ...inputs, targetOutputPaths: this.toScratchOutputPaths(inputs, clones) },
        collector,
      );
      const commitMessageByTarget = await this.resolveCommitMessages(
        built,
        clones,
        flags.commitMessageSource,
      );
      return await this.commitBuilt(built, {
        ...flags,
        inputs,
        clones,
        integrationChainService,
        collector,
        commitMessageByTarget,
      });
    } catch (error) {
      if (error instanceof DomainException) {
        return { writtenTargets: [], failedTargets: [], error };
      }
      throw error;
    } finally {
      await rm(scratchRoot, { recursive: true, force: true });
    }
  }

  /**
   * Checks each clone that will be built, in the workspace's order, and finds its integrated branch
   * and, under `--config-branch`, prepares the config branch's own.
   *
   * @param inputs - the stage's inputs.
   * @param scratchRoot - the run's scratch root, POSIX.
   * @param integrationChainService - the run's merge chain.
   * @param flags - the config branch to build onto (absent for the integrated branch), and
   *   `--push` and `--resume`, which a config branch build refuses; and the config branch a merge
   *   copies, whose branches are taken from `origin` where the clone has none (a fresh runner).
   * @returns each one's clone, scratch path, `production_repo`, `keep_files`, integrated branch and
   *   config branch. A target without an output path is left out: the build stage reports it as a
   *   missing output path.
   * @throws DependencyOutputMissingException when a target is built on one the run leaves out.
   * @throws IntegrateRepoInvalidException when a clone or its integrated branch is unusable.
   * @throws ConfigBranchRefusedException when the config branch's name is refused, or a config
   *   branch build was asked to push or resume.
   */
  private async prepareClones(
    inputs: ITargetBuildInputs,
    scratchRoot: string,
    integrationChainService: IntegrationChainService,
    flags: IIntegrationFlags,
  ): Promise<IIntegrationClone[]> {
    const { publication } = this.parts.configBranchService;
    const { targets: targetConfigs, organization } = inputs.config;
    const clones: IIntegrationClone[] = [];
    const targets = this.parts.dependencyTargetService.requireDependencies(
      this.listTargets(inputs),
    );
    for (const { target, outputPath } of targets) {
      const targetBlock = readTargetBlock(targetConfigs ?? {}, target);
      const cloneRequest: IProductionCloneRequest = {
        target,
        outputPath,
        productionRepo: this.resolveCloneRepository(targetBlock, organization.github_org),
      };
      await this.parts.productionCloneService.assertClone(cloneRequest);
      const releaseBranch = resolveReleaseBranch(targetConfigs, target, organization.github_org);
      const integratedBranch = await integrationChainService.prepareIntegratedBranch(
        cloneRequest,
        releaseBranch,
      );
      if (flags.mergedConfigBranch !== undefined) {
        await publication.ensureLocalBranches(outputPath, flags.mergedConfigBranch);
      }
      clones.push({
        ...cloneRequest,
        scratchPath: `${scratchRoot}/${target}`,
        keepFiles: targetBlock?.keep_files ?? [],
        integratedBranch,
        configBranch:
          flags.configBranch === undefined
            ? null
            : await this.prepareConfigBranch(
                this.toConfigBranchRequest(
                  { outputPath, target, integratedBranch },
                  flags.configBranch,
                ),
                releaseBranch,
                flags,
              ),
      });
    }
    return clones;
  }

  /**
   * Prepares a config branch's `codegen/<B>` and `integrated/<B>` before anything is built, refusing
   * a build that asks it to push or resume (569-W): `ConfigBranchService` pushes nothing, and a
   * config branch opens no review to resume (ON-61).
   *
   * @param request - the clone, the config branch and its parent, the integrated branch.
   * @param releaseBranch - the target's release branch, which is never pushed as a config branch.
   * @param flags - `--push`, `--resume`, and whether the config branch's own branches are pushed.
   * @returns the config branch's three branches.
   * @throws ConfigBranchRefusedException when `--push` or `--resume` is set, the name is refused, or
   *   the branch is to be pushed and could be somebody else's.
   */
  private async prepareConfigBranch(
    request: IConfigBranchRequest,
    releaseBranch: string,
    flags: IIntegrationFlags,
  ): Promise<IConfigBranchNames> {
    if (flags.isPushing || flags.isResuming) {
      throw ConfigBranchRefusedException.pushOrResume(request);
    }
    if (flags.isPushingConfigBranch === true) {
      await this.parts.configBranchService.publication.assertPushable(request, releaseBranch);
    }
    return this.parts.configBranchService.prepare(request);
  }

  /** Names a config branch of a target's clone, whose parent is the clone's integrated branch. */
  private toConfigBranchRequest(
    clone: Pick<IIntegrationClone, 'outputPath' | 'target' | 'integratedBranch'>,
    configBranch: string,
  ): IConfigBranchRequest {
    const { outputPath: repositoryPath, target, integratedBranch: parentBranch } = clone;
    return { repositoryPath, target, configBranch, parentBranch };
  }

  /**
   * Lists the targets that will be built and have an output path, in the workspace's order.
   *
   * @param inputs - the stage's inputs.
   * @returns each one's target and output path.
   */
  private listTargets(inputs: ITargetBuildInputs): ITargetBuildInputs['targetOutputPaths'] {
    return inputs.targetOutputPaths.filter(
      ({ target }) =>
        inputs.enabledTargets.includes(target) &&
        this.parts.shippedTargets.includes(target) &&
        !inputs.blockedTargets.includes(target),
    );
  }

  /**
   * Reads the repository the clone check compares `origin` with (F37).
   *
   * @param targetBlock - the target's block, if the config lists it.
   * @param githubOrg - `organization.github_org`, which files a bare `production_repo`.
   * @returns the resolved `production_repo` (`resolveProductionRepo`); a value that names no
   *   repository as written, so the check's refusal quotes it (R44); `null` when unset.
   */
  private resolveCloneRepository(
    targetBlock: ISkippableTargetConfig | undefined,
    githubOrg: string | undefined,
  ): string | null {
    const productionRepo = targetBlock?.production_repo;
    return resolveProductionRepo(productionRepo, githubOrg) ?? productionRepo ?? null;
  }

  /**
   * Points each clone's target at its scratch path, and leaves the other targets' paths as they are.
   *
   * @param inputs - the stage's inputs.
   * @param clones - the targets to integrate.
   * @returns the output paths the build stage writes to.
   */
  private toScratchOutputPaths(
    inputs: ITargetBuildInputs,
    clones: readonly IIntegrationClone[],
  ): ITargetBuildInputs['targetOutputPaths'] {
    return inputs.targetOutputPaths.map((entry) => {
      const clone = clones.find(({ target }) => target === entry.target);
      return clone === undefined ? entry : { target: entry.target, outputPath: clone.scratchPath };
    });
  }

  /**
   * Commits each built target onto its clone, in the order they were built.
   *
   * @param built - how the build stage ended, with every target at its scratch path.
   * @param run - the clones, the model's hashes, `--push` and the collector.
   * @returns the build's outcome with each written target's path set to its clone, and, when a
   *   commit or push failed, that failure and the targets it left uncommitted as not written. A
   *   target whose custom-code invariant failed is not written either.
   */
  private async commitBuilt(
    built: ITargetsOutcome,
    run: IIntegrationRun,
  ): Promise<ITargetsOutcome> {
    const writtenTargets: IWrittenTarget[] = [];
    const resetTargets: string[] = [];
    for (const [index, written] of built.writtenTargets.entries()) {
      const clone = this.findClone(run, written.target);
      let isHeld: boolean;
      try {
        isHeld = await this.commitOne(clone, written.ownedOutput, run);
      } catch (error) {
        if (!(error instanceof DomainException)) {
          throw error;
        }
        const uncommitted = built.writtenTargets.slice(index).map(({ target }) => target);
        return {
          writtenTargets,
          failedTargets: [...built.failedTargets, ...resetTargets, ...uncommitted],
          error,
        };
      }
      if (isHeld) {
        writtenTargets.push({
          ...written,
          outputPath: clone.outputPath,
          committedBranch: clone.configBranch?.codegenBranch ?? generatedBranch,
        });
      } else {
        resetTargets.push(written.target);
      }
    }
    return { ...built, writtenTargets, failedTargets: [...built.failedTargets, ...resetTargets] };
  }

  /**
   * Asks the caller's source for the commit messages of the targets that were built, before any is
   * committed.
   *
   * @param built - how the build stage ended.
   * @param clones - the run's clones, in the workspace's order.
   * @param source - the caller's source, or `undefined` for the fixed text everywhere.
   * @returns each built target's message, by target; empty without a source.
   */
  private async resolveCommitMessages(
    built: ITargetsOutcome,
    clones: readonly IIntegrationClone[],
    source: ICommitMessageSource | undefined,
  ): Promise<ReadonlyMap<string, string>> {
    if (source === undefined) {
      return new Map();
    }
    const builtTargets = new Set(built.writtenTargets.map(({ target }) => target));
    return source.resolveMessages(
      clones
        .filter(({ target }) => builtTargets.has(target))
        .map(({ target, outputPath }) => ({ target, outputPath })),
    );
  }

  /**
   * Finds the clone a built target commits onto.
   *
   * @param run - the run's clones.
   * @param target - the built target.
   * @returns its clone.
   * @throws Error, an internal fault, when the build stage wrote a target no clone was prepared for.
   */
  private findClone(run: IIntegrationRun, target: string): IIntegrationClone {
    const clone = run.clones.find((candidate) => candidate.target === target);
    if (clone === undefined) {
      throw new Error(`The ${target} target was built but has no clone to commit onto.`);
    }
    return clone;
  }

  /**
   * Commits one built target onto `generated` (or `codegen/<B>`), then runs the merge chain onto
   * its integrated branch (or `integrated/<B>`), which also pushes under `--push`, then merges the
   * run's `mergedConfigBranch`, if any, into that integrated branch.
   *
   * @param clone - the target, its clone, its scratch directory and its integrated branch.
   * @param ownedOutput - the target's owned paths and scaffold files, which the generated commit
   *   leaves to the user (M20 task 1543); `null` for an SDK target.
   * @param run - the model's hashes, `--push`, `--resume`, the config branch to merge and the
   *   collector.
   * @returns whether the custom code held; when not, the clone's branches were reset and the
   *   target is reported as not written, so the run fails whatever `--fail-on` says (P5).
   * @throws ConfigBranchConflictException when the merged config branch's copy conflicts or fails
   *   post-merge vetting; the integrated branch keeps the integration and the copy did not land.
   * @throws ConfigBranchRefusedException when the merged config branch cannot be merged.
   */
  private async commitOne(
    clone: IIntegrationClone,
    ownedOutput: IOwnedTargetOutput | null,
    run: IIntegrationRun,
  ): Promise<boolean> {
    const committedGenerated = await this.parts.generatedCommitService.commit(
      {
        repositoryPath: clone.outputPath,
        branch: clone.configBranch?.codegenBranch ?? generatedBranch,
        treeDirectory: clone.scratchPath,
        target: clone.target,
        keepFiles: clone.keepFiles,
        scaffold: await this.parts.scaffoldCommitService.resolveScaffold(
          clone,
          ownedOutput,
          run.collector,
        ),
        specHash: run.inputs.model.specHash,
        configHash: run.inputs.model.configHash,
        generatorVersion: this.parts.generatorVersion,
        messageText: run.commitMessageByTarget.get(clone.target),
      },
      run.collector,
    );
    if (clone.configBranch !== null) {
      return this.integrateConfigBranch(clone, clone.configBranch, committedGenerated, run);
    }
    const treeCheck = await this.bindTreeCheck(clone, run);
    const isHeld = await run.integrationChainService.integrate(
      {
        repositoryPath: clone.outputPath,
        target: clone.target,
        integratedBranch: clone.integratedBranch,
        committedGenerated,
        isPushing: run.isPushing,
        isResuming: run.isResuming,
        mergedConfigBranch: run.mergedConfigBranch,
        treeCheck,
      },
      run.collector,
    );
    if (!isHeld || run.mergedConfigBranch === undefined) {
      return isHeld;
    }
    return this.parts.configBranchService.mergeIntoParent(
      this.toConfigBranchRequest(clone, run.mergedConfigBranch),
      { treeCheck, isPushing: run.isPushing },
      run.collector,
    );
  }

  /**
   * Binds the target's type check to this run: its model, and the tree of each target it is built on, which the
   * run has integrated already.
   *
   * @param clone - the target.
   * @param run - the build's inputs, the clones with their scratch folders, and the collector.
   * @returns the check.
   */
  private async bindTreeCheck(
    clone: IIntegrationClone,
    run: IIntegrationRun,
  ): Promise<IIntegratedTreeCheck> {
    return this.parts.integratedTreeCheckService.bindModel(
      this.parts.targetBuildService.resolveTargetModel(clone.target, run.inputs),
      run.inputs.isOffline,
      run.collector,
      await this.parts.dependencyTreeService.createPathResolver(clone.target, run.clones),
    );
  }

  /**
   * Carries what one build committed on `codegen/<B>` onto `integrated/<B>` (569-W), vetted with
   * the target's type check as the integrated branch is, and pushes the config branch's branches when
   * the run asks for it and the custom code held.
   *
   * @param clone - the target, its clone and its integrated branch, the config branch's parent.
   * @param names - the config branch's three branches.
   * @param committedCodegen - what this build committed on `codegen/<B>`, or `null` for nothing.
   * @param run - the SDK model the check is bound to, and the collector.
   * @returns whether the custom code held on `integrated/<B>`.
   * @throws ConfigBranchConflictException when a pick conflicts or fails post-merge vetting; nothing
   *   is pushed.
   * @throws PushRejectedException when `origin` rejects the push.
   */
  private async integrateConfigBranch(
    clone: IIntegrationClone,
    names: IConfigBranchNames,
    committedCodegen: string | null,
    run: IIntegrationRun,
  ): Promise<boolean> {
    const { configBranchService } = this.parts;
    const request = this.toConfigBranchRequest(clone, names.configBranch);
    const isHeld = await configBranchService.integrate(
      request,
      committedCodegen,
      await this.bindTreeCheck(clone, run),
      run.collector,
    );
    if (isHeld && run.isPushingConfigBranch === true) {
      await configBranchService.publication.push(request);
    }
    return isHeld;
  }
}
