import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { checkCommandTimeoutMs, ToolchainNotFoundException } from '@stainlex/core';
import { DiagnosticSeverity, DomainException, type IDiagnostic } from '@stainlex/diagnostics';
import { generatedBranch, productionRemote } from '@stainlex/repo';
import { ToolchainKind } from '@stainlex/writer-kit';

import { previewBranchPrefix } from '../constants/artefact-pack.constant.js';
import { previewArtefactsDirectoryName } from '../constants/preview-comment.constant.js';
import { PreviewArtefactKind } from '../enums/preview-artefact-kind.enum.js';
import type { IArtefactPackOutcome } from '../interfaces/i-artefact-pack-outcome.js';
import type { IArtefactPackParts } from '../interfaces/i-artefact-pack-parts.js';
import type { IArtefactPackRequest } from '../interfaces/i-artefact-pack-request.js';

/** The file names each kind a tool packs ends with. */
const packedFileSuffixes: Readonly<
  Record<Exclude<PreviewArtefactKind, PreviewArtefactKind.goModuleCommit>, readonly string[]>
> = {
  [PreviewArtefactKind.npmTarball]: ['.tgz'],
  [PreviewArtefactKind.pythonDistribution]: ['.whl', '.tar.gz'],
};

/** How much of a failed tool's output the diagnostic keeps at each end. */
const toolOutputLimitChars = 2000;

/**
 * Packs one target's preview artefact (F40: "an npm tarball, a Python wheel and sdist, a Go module
 * commit"; M6 design §3.2.9).
 *
 * @remarks
 * - **TypeScript.** The SDK's own `scripts/bootstrap` installs its dependencies with the SDK's own
 *   package manager (F34), from the configured registry in CI, or offline from a seeded store when
 *   the package manager's own variables say so (`pnpm_config_offline`), exactly as a fresh clone is
 *   bootstrapped. Then `scripts/build-all`, which the SDK's `build` script runs and the release's
 *   `bin/publish-npm` runs through the package manager before it publishes (579), so the tarball
 *   holds `dist/`. Then `npm pack` into `artefacts/typescript/`. A failed install or build is
 *   `Action/ArtefactPackFailed`, never a tarball of metadata alone.
 * - **Python.** `uv build --out-dir artefacts/python/`: a wheel and an sdist. Whether uv may reach an
 *   index is uv's own configuration (`UV_OFFLINE`, `UV_FIND_LINKS`), so a CI job and an offline test
 *   run the same command.
 * - **Go.** The module's directory goes into `artefacts/go/`, and is what the comment says to install.
 *   Where the output path is a clone of the SDK repository, the module is also committed there onto
 *   `codegen/preview/<ref>`, from `generated`'s tip when there is one. Nothing is pushed, so that commit
 *   is the run's own; the generated workflow, which a fork runs without a token, has no clone.
 * - bash, npm and uv run through `IToolchain` and the process runner, never a shell. A missing toolchain
 *   is `Toolchain/NotFound`, and any other failure `Action/ArtefactPackFailed` with the tool's
 *   output: a target that cannot be packed is always reported (P1).
 */
export class ArtefactPackService {
  /**
   * @param parts - the process runner, the toolchain and the git services.
   */
  constructor(private readonly parts: IArtefactPackParts) {}

  /**
   * Packs one target.
   *
   * @param request - the target, its head output and where artefacts go.
   * @returns the artefact, or `null` with the diagnostic that says why it is missing.
   */
  async pack(request: IArtefactPackRequest): Promise<IArtefactPackOutcome> {
    try {
      return await this.packTarget(request);
    } catch (error) {
      if (error instanceof ToolchainNotFoundException) {
        return this.toFailure(request.target, error.message, error.diagnosticCode);
      }
      if (error instanceof DomainException) {
        return this.toFailure(request.target, error.message);
      }
      throw error;
    }
  }

  /**
   * Runs the target's own cell.
   *
   * @param request - the target and its directories.
   * @returns how packing ended.
   */
  private packTarget(request: IArtefactPackRequest): Promise<IArtefactPackOutcome> {
    switch (request.target) {
      case 'typescript':
        return this.packNpmTarball(request);
      case 'python':
        return this.packPythonDistribution(request);
      case 'go':
        return this.packGoModule(request);
      default:
        return Promise.resolve(
          this.toFailure(request.target, `stainlex has no preview artefact for ${request.target}.`),
        );
    }
  }

  /**
   * Installs the TypeScript package's dependencies, builds it and packs it with npm.
   *
   * @param request - the target and its directories.
   * @returns the tarball, or the failure.
   */
  private async packNpmTarball(request: IArtefactPackRequest): Promise<IArtefactPackOutcome> {
    const { toolchain } = this.parts;
    const bash = toolchain.resolve(ToolchainKind.bash);
    const node = toolchain.resolve(ToolchainKind.nodePackage);
    const npm = toolchain.resolve(ToolchainKind.npm);
    const artefactDirectory = await this.prepareArtefactDirectory(request);
    const failure =
      (await this.runTool(request, bash, ['scripts/bootstrap'])) ??
      (await this.runTool(request, bash, ['scripts/build-all'])) ??
      (await this.runTool(request, node, [npm, 'pack', '--pack-destination', artefactDirectory]));
    if (failure !== null) {
      return failure;
    }
    return this.toPackedFiles(request, PreviewArtefactKind.npmTarball, artefactDirectory);
  }

  /**
   * Builds the Python wheel and sdist with uv.
   *
   * @param request - the target and its directories.
   * @returns the two files, or the failure.
   */
  private async packPythonDistribution(
    request: IArtefactPackRequest,
  ): Promise<IArtefactPackOutcome> {
    const uv = this.parts.toolchain.resolve(ToolchainKind.uv);
    const artefactDirectory = await this.prepareArtefactDirectory(request);
    const failure = await this.runTool(request, uv, [
      'build',
      '--out-dir',
      artefactDirectory,
      request.outputDirectory,
    ]);
    if (failure !== null) {
      return failure;
    }
    return this.toPackedFiles(request, PreviewArtefactKind.pythonDistribution, artefactDirectory);
  }

  /**
   * Puts the Go module's directory beside the other artefacts, and commits it onto its preview branch
   * where the run has a clone of the SDK repository.
   *
   * @param request - the target, its head output, its SDK repository and the head branch.
   * @returns the module's directory and its commit, if any, or the failure.
   */
  private async packGoModule(request: IArtefactPackRequest): Promise<IArtefactPackOutcome> {
    const { repositoryPath } = request;
    const isCommitted = repositoryPath !== null && existsSync(join(repositoryPath, '.git'));
    const branch = `${previewBranchPrefix}${request.headRef}`;
    if (
      isCommitted &&
      !(await this.parts.gitBranchService.isValidBranchName(repositoryPath, branch))
    ) {
      return this.toFailure(request.target, `git refuses ${branch} as a branch name.`);
    }
    const commit = isCommitted ? await this.commitOnBranch(repositoryPath, branch, request) : null;
    const artefactDirectory = await this.prepareArtefactDirectory(request);
    await cp(request.outputDirectory, artefactDirectory, { recursive: true });
    return {
      artefact: {
        kind: PreviewArtefactKind.goModuleCommit,
        files: [this.toPreviewPath(request, artefactDirectory)],
        branch: isCommitted ? branch : null,
        commit,
      },
      diagnostics: [],
    };
  }

  /**
   * Commits the module's tree onto the branch, creating the branch at `generated`'s tip, or as a
   * root commit when the repository has no `generated` yet.
   *
   * @returns the branch's tip: the new commit, or the tip when the tree was already committed.
   */
  private async commitOnBranch(
    repositoryPath: string,
    branch: string,
    request: IArtefactPackRequest,
  ): Promise<string> {
    const { gitRepositoryService, generatedBranchService } = this.parts;
    const message = { text: request.commitMessage, trailers: [] };
    const hasBranch =
      (await generatedBranchService.ensureLocalBranch(repositoryPath, branch, productionRemote)) ||
      (await this.startFromGenerated(repositoryPath, branch));
    if (!hasBranch) {
      return generatedBranchService.commitRootTree(
        repositoryPath,
        branch,
        request.outputDirectory,
        message,
      );
    }
    const commit = await gitRepositoryService.commitTree(
      repositoryPath,
      branch,
      request.outputDirectory,
      message,
    );
    return (
      commit ?? (await gitRepositoryService.resolveRevision(repositoryPath, `refs/heads/${branch}`))
    );
  }

  /**
   * Creates the branch at `generated`'s tip when the repository has a `generated` branch.
   *
   * @returns whether the branch now exists.
   */
  private async startFromGenerated(repositoryPath: string, branch: string): Promise<boolean> {
    const { gitBranchService } = this.parts;
    const start = await gitBranchService.findTip(repositoryPath, `refs/heads/${generatedBranch}`);
    if (start === null) {
      return false;
    }
    await gitBranchService.updateBranches(repositoryPath, [
      { branch, expectedTip: null, target: start },
    ]);
    return true;
  }

  /**
   * Runs one tool in the target's head output.
   *
   * @returns `null` when it exited 0, else the failure with its output.
   */
  private async runTool(
    request: IArtefactPackRequest,
    command: string,
    args: readonly string[],
  ): Promise<IArtefactPackOutcome | null> {
    const outcome = await this.parts.childProcessService.run({
      command,
      args,
      cwd: request.outputDirectory,
      environment: {},
      timeoutMs: checkCommandTimeoutMs,
      outputLimitChars: toolOutputLimitChars,
      isEnvironmentIsolated: false,
    });
    if (outcome.exitCode === 0) {
      return null;
    }
    const reason =
      outcome.spawnError ?? (outcome.timedOut ? 'timed out' : `exit ${String(outcome.exitCode)}`);
    return this.toFailure(
      request.target,
      `The ${request.target} artefact could not be packed: ${args.slice(-4).join(' ')} failed (${reason}).\n${outcome.output}`,
    );
  }

  /**
   * Empties and creates `artefacts/<target>/`, so it holds only this run's files.
   *
   * @returns its absolute path.
   */
  private async prepareArtefactDirectory(request: IArtefactPackRequest): Promise<string> {
    const directory = join(request.previewDirectory, previewArtefactsDirectoryName, request.target);
    await rm(directory, { recursive: true, force: true });
    await mkdir(directory, { recursive: true });
    return directory;
  }

  /**
   * Lists what a tool packed: only the package files, not what else it writes there (uv writes a
   * `.gitignore` into its output directory).
   *
   * @returns the artefact, its files relative to the preview directory, POSIX, sorted.
   */
  private async toPackedFiles(
    request: IArtefactPackRequest,
    kind: keyof typeof packedFileSuffixes,
    artefactDirectory: string,
  ): Promise<IArtefactPackOutcome> {
    const suffixes = packedFileSuffixes[kind];
    const names = (await readdir(artefactDirectory))
      .filter((name) => suffixes.some((suffix) => name.endsWith(suffix)))
      .sort();
    const files = names.map((name) => this.toPreviewPath(request, join(artefactDirectory, name)));
    return { artefact: { kind, files, branch: null, commit: null }, diagnostics: [] };
  }

  /** Writes a path the way the comment names it: relative to the preview directory, POSIX. */
  private toPreviewPath(request: IArtefactPackRequest, path: string): string {
    return relative(request.previewDirectory, path).replaceAll('\\', '/');
  }

  /**
   * Reports a target that has no artefact.
   *
   * @param target - the target.
   * @param message - why, resolved.
   * @param code - `Action/ArtefactPackFailed`, or `Toolchain/NotFound` for a missing tool.
   * @returns no artefact and the one Error diagnostic.
   */
  private toFailure(
    target: string,
    message: string,
    code = 'Action/ArtefactPackFailed',
  ): IArtefactPackOutcome {
    const diagnostic: IDiagnostic = {
      code,
      severity: DiagnosticSeverity.error,
      message,
      location: { spec: null, config: null, surface: null },
      target,
      fix: null,
    };
    return { artefact: null, diagnostics: [diagnostic] };
  }
}
