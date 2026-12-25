import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';

import type {
  IIntegratedTreeCheck,
  IIntegratedTreeCheckOutcome,
  IIntegratedTreeCheckRequest,
} from '@stainlex/repo';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import type { ISdkModel } from '@stainlex/sdk-model';
import {
  type IToolchain,
  type IToolCommand,
  type ISdkTargetWriter,
  TargetCheckStep,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { integratedTreeCheckCommands } from '../constants/integrated-tree-check-commands.constant.js';
import type { IVettingCheck } from '../interfaces/i-vetting-check.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import { MissingTargetWriterException } from '../exceptions/missing-target-writer.exception.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import type { ITreeErrorLine } from '../interfaces/i-tree-error-line.js';
import type { CheckCommandRunnerService } from './check-command-runner.service.js';
import type { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { refuseDependencyOutputPath } from './refuse-dependency-output-path.function.js';

/** The name prefix of the directory a vetting check's check-only configs are written to. */
const configDirectoryPrefix = 'stainlex-vet-config-';

/** A terminal colour escape (`ESC[...m`), stripped before paths are read, so colour never garbles one. */
const colourEscapePattern = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'gu');

/**
 * A source file a type checker names before a position: `path(1,2)` (tsc), `path:1:2` (pyright,
 * mypy, go vet), with an optional Windows drive. The path is relative to where the check ran, or
 * absolute.
 */
const flaggedFilePattern = /((?:[A-Za-z]:)?[^\s'"():]+\.(?:ts|tsx|mts|cts|py|pyi|go))(?=[(:])/gu;

/**
 * One positioned error line: an optional `vet: ` prefix (go vet), the file, its position
 * (`(1,2)` for tsc, `:1:2` or `:1` for the rest) and what follows. Stainlex's own reading of what
 * the checkers print, UNCONFIRMED against their documentation.
 */
const errorLinePattern =
  /^(?:vet: )?((?:[A-Za-z]:)?[^\s'"():]+\.(?:ts|tsx|mts|cts|py|pyi|go))(?:\((\d+),\d+\)|:(\d+)(?::\d+)?)\s*(?:-\s*)?:?\s*(.*)$/u;

/** A positioned line that is not an error: the checkers' warnings, notes and hints. */
const notErrorMessagePattern = /^(?:warning|note|information|hint)\b/iu;

/**
 * An error that says a package cannot be found on this machine, so it belongs to the environment,
 * not the code: tsc TS2307 and TS7016, pyright `reportMissingImports` and `reportMissingModuleSource`, mypy
 * `import-not-found`, `import-untyped` and `import`, and go's missing-package messages (go 1.27,
 * offline, reproduced for G2): `no required module provides package <path>` (go.mod lacks the
 * module), `cannot find module providing package <path>: module lookup disabled by GOPROXY=off`
 * (a lookup go.mod does not settle, as under `-mod=mod`) and `missing go.sum entry for module
 * providing package <path>`, and `<module>@<version>: missing go.sum entry for go.mod file` (go.sum
 * lacks a required module's `go.mod` hash, so go cannot load the module graph to resolve an import
 * go.mod does not settle; the message names no package, so the import it stops at is read from the
 * source). Stainlex's own list, UNCONFIRMED against the checkers' documentation.
 */
const unresolvedModulePattern =
  /error TS(?:2307|7016)\b|reportMissingImports|reportMissingModuleSource|\[import(?:-not-found|-untyped)?\]|cannot find package|no required module provides package|cannot find module providing package|missing go\.sum entry for (?:module providing package|go\.mod file)|could not import \S+ \((?:no required module|cannot find|no Go files)/u;

/** The import path a go missing-package message names: what follows `providing package` or `provides package`. */
const goMissingPackagePattern = /\bprovid(?:es|ing) package ([^\s:;]+)/u;

/** go's missing `go.mod` hash, which names a required module, not the package that needed it. */
const goModFileSumMessage = 'missing go.sum entry for go.mod file';

/** The import path a Go import spec's line quotes, with or without a name before it. */
const goImportSpecPattern = /^\s*(?:import\s+)?(?:[\w.]+\s+)?"([^"]+)"/u;

/** The module path a `go.mod` declares, with or without quotes. */
const goModulePathPattern = /^module\s+"?([^\s"]+)"?/mu;

/**
 * The toolchains whose checker prints follow-on errors for an unresolved import (G2 round 2):
 * pyright and mypy in strict mode type what the import would give as unknown, so its every use can
 * fail too (seeded pyright 1.1.399 prints `Type of "mark" is unknown` for `@pytest.mark` without
 * pytest). tsc types an unresolved import as `any` and go vet stops at the package, so neither is
 * listed. Stainlex's own reading, UNCONFIRMED against the checkers' documentation.
 */
const importCascadingToolchains: readonly ToolchainKind[] = [
  ToolchainKind.pyright,
  ToolchainKind.python,
];

/**
 * Type-checks a tree the merge chain made, for `build --integrate`'s post-merge vetting (F37, M6b
 * task 570-V): the repo package's `IIntegratedTreeCheck`, run through the build's check runner.
 *
 * @remarks
 * - TypeScript runs its writer's lint step, `tsc --noEmit`, from the writer's check-only configs
 *   built from the run's SDK model, which give it stainlex's installed toolchain and type packages
 *   by absolute path (ruling G42), so it needs no `node_modules` and no network.
 * - A target with `integratedTreeCheckCommands` runs its first command
 *   whose toolchain resolves: pyright, else mypy, for Python; `go vet` for Go.
 * - pyright is the pinned one the build and diff use (`STAINLEX_TOOLCHAIN_PYRIGHT`, else the pinned
 *   package in the user cache, installed when absent unless the run is offline; never one on
 *   `PATH`), given `--pythonpath` with the Python toolchain's interpreter (G2 round 2, as the parity
 *   check does), so it resolves the SDK's dependencies through the declared toolchain
 *   (`STAINLEX_TOOLCHAIN_PYTHON`, else `PATH`), as mypy already does, and the command shows which.
 *   With no Python toolchain pyright is skipped, as mypy is. When its online install fails, the
 *   vet raises a `Toolchain/EnvironmentUnavailable` Warning and runs mypy, as `build` writes the SDK
 *   unchecked (ruling on task 1350, Q5); offline with pyright not cached, it throws.
 * - A check that cannot run (its toolchain is missing, it cannot start, it times out) throws: no
 *   review can fix that, so the run fails before anything is pushed.
 * - The files the output names inside the tree are its flagged paths, read from everything the
 *   check printed: only the excerpt in the diagnostic is cut for display.
 * - A go missing-package error naming a package under the tree's own `go.mod` module path is an
 *   error of the code, not an unresolved module: only a third-party one is the machine's (G2).
 * - Each positioned error line is also read as `path: message` without its position, sorted with
 *   repeats kept, and split into unresolved-module errors and the rest (G2): vetting compares the
 *   rest between a merged tree and its parent.
 * - The config directory is removed on every path; the tree is only read.
 */
export class IntegratedTreeCheckService {
  /**
   * @param writers - the registered SDK writers, which declare each target's lint step and configs.
   * @param checkCommandRunnerService - runs each command and finds installed packages.
   * @param toolchain - tells which preferred toolchain is on the machine.
   * @param pythonCheckEnvironmentService - resolves, and installs when absent, the pinned pyright.
   */
  constructor(
    private readonly writers: readonly ISdkTargetWriter[],
    private readonly checkCommandRunnerService: CheckCommandRunnerService,
    private readonly toolchain: IToolchain,
    private readonly pythonCheckEnvironmentService: Pick<
      PythonCheckEnvironmentService,
      'ensurePyright'
    >,
  ) {}

  /**
   * Binds the check to one run's SDK model, which the check-only configs are built from.
   *
   * @param model - the SDK model the run built.
   * @param isOffline - whether the run is offline, so the pinned pyright is not installed.
   * @param collector - receives the Warning of a pinned pyright that could not be installed.
   * @returns the check the merge chain runs over each merged pick. It chooses each target's command
   *   once, so every tree it vets, a merged one and its parent, is checked by the same checker, and a
   *   failed pyright install is tried and warned of once.
   */
  bindModel(
    model: ISdkModel,
    isOffline: boolean,
    collector: DiagnosticCollector,
  ): IIntegratedTreeCheck {
    const checksByTarget = new Map<string, Promise<IVettingCheck>>();
    return {
      check: async (request): Promise<IIntegratedTreeCheckOutcome> => {
        const writer = this.writers.find((candidate) => candidate.target === request.target);
        if (writer === undefined) {
          throw new MissingTargetWriterException(request.target);
        }
        const vettingCheck =
          checksByTarget.get(writer.target) ?? this.selectCheck(writer, isOffline, collector);
        checksByTarget.set(writer.target, vettingCheck);
        return this.runCheck(model, request, writer, await vettingCheck);
      },
    };
  }

  /**
   * Type-checks one tree with its target's command.
   *
   * @param model - the SDK model the check-only configs are built from.
   * @param request - the target and the tree.
   * @param isOffline - whether the pinned pyright may not be installed; `false` by default.
   * @param collector - receives the Warning of a pinned pyright that could not be installed online;
   *   a collector of the check's own by default, whose findings no one reads.
   * @returns whether it passed, the command as typed, and the excerpt of what it printed.
   * @throws MissingTargetWriterException when no writer is registered for the target.
   * @throws ToolchainNotFoundException when the command's toolchain is not on the machine.
   * @throws CheckEnvironmentUnavailableException when the pinned pyright is not cached offline.
   * @throws CheckCommandUnavailableException when the command cannot start or times out.
   */
  check(
    model: ISdkModel,
    request: IIntegratedTreeCheckRequest,
    isOffline = false,
    collector = new DiagnosticCollector(diagnosticCatalogue),
  ): Promise<IIntegratedTreeCheckOutcome> {
    return this.bindModel(model, isOffline, collector).check(request);
  }

  /**
   * Runs a chosen check over one tree, from the check-only configs its writer builds.
   *
   * @param model - the SDK model the check-only configs are built from.
   * @param request - the target and the tree.
   * @param writer - the target's writer.
   * @param vettingCheck - the command, and for pyright the environment it runs in.
   * @returns whether it passed, the command as typed, and the excerpt of what it printed.
   * @throws CheckCommandUnavailableException when the command cannot start or times out.
   */
  private async runCheck(
    model: ISdkModel,
    request: IIntegratedTreeCheckRequest,
    writer: ISdkTargetWriter,
    { command, checkEnvironment }: IVettingCheck,
  ): Promise<IIntegratedTreeCheckOutcome> {
    const { target, treeDirectory } = request;
    const configDirectory = await mkdtemp(join(tmpdir(), configDirectoryPrefix));
    try {
      const configFiles = writer.buildCheckConfigFiles(model, {
        sdkPath: treeDirectory,
        configDirectory,
        resolvePackageDirectory: (packageName) =>
          this.checkCommandRunnerService.resolveInstalledPath(target, packageName),
        resolveDependencyOutputPath: refuseDependencyOutputPath,
      });
      for (const file of configFiles) {
        await writeFile(join(configDirectory, file.path), file.content, 'utf8');
      }
      const workingDirectory = configFiles.length === 0 ? treeDirectory : configDirectory;
      const outcome = await this.checkCommandRunnerService.runCommand(
        { target, step: TargetCheckStep.lint, workingDirectory, environment: {}, checkEnvironment },
        command,
      );
      const { errors, unresolvedModuleErrors } = await this.splitErrors(
        outcome.output,
        command,
        workingDirectory,
        treeDirectory,
      );
      return {
        isPassed: outcome.succeeded,
        command: [
          command.command,
          ...command.args,
          ...(checkEnvironment === undefined
            ? []
            : ['--pythonpath', checkEnvironment.pythonInterpreter]),
        ].join(' '),
        outputExcerpt: outcome.outputExcerpt,
        flaggedPaths: this.listFlaggedPaths(outcome.output, workingDirectory, treeDirectory),
        errors,
        unresolvedModuleErrors,
        isUnresolvedImportCascading: importCascadingToolchains.includes(command.toolchain),
        treeModuleNames: await this.listTreeModuleNames(command, treeDirectory),
      };
    } finally {
      await rm(configDirectory, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Lists a check's errors and splits them into the code's own and the unresolved-module ones, the
   * machine's. A go missing-package error naming a package under the tree's own `go.mod` module path
   * is the code's: the merge removed or renamed that package, and go names only the import path (G2).
   *
   * @param output - what the check printed.
   * @param command - the check, whose toolchain says whether the tree is Go.
   * @param workingDirectory - where it ran, which a relative path is relative to.
   * @param treeDirectory - the tree, whose `go.mod` names the module for a Go check.
   * @returns the errors and the unresolved-module errors, each sorted as listed.
   */
  private async splitErrors(
    output: string,
    command: IToolCommand,
    workingDirectory: string,
    treeDirectory: string,
  ): Promise<Pick<IIntegratedTreeCheckOutcome, 'errors' | 'unresolvedModuleErrors'>> {
    const goMod =
      command.toolchain === ToolchainKind.go
        ? await readFile(join(treeDirectory, 'go.mod'), 'utf8').catch(() => '')
        : '';
    const [, modulePath = ''] = goModulePathPattern.exec(goMod) ?? [];
    const isLocal = (importPath: string): boolean =>
      modulePath !== '' && (importPath === modulePath || importPath.startsWith(`${modulePath}/`));
    const errorLines = this.listErrorLines(output, workingDirectory, treeDirectory);
    const importPaths = await Promise.all(
      errorLines.map((error) => this.readImportPath(error, treeDirectory)),
    );
    const isUnresolved = errorLines.map(
      ({ text }, index) => unresolvedModulePattern.test(text) && !isLocal(importPaths[index] ?? ''),
    );
    const listTexts = (isWanted: boolean): string[] =>
      errorLines.filter((_, index) => isUnresolved[index] === isWanted).map(({ text }) => text);
    return { errors: listTexts(false), unresolvedModuleErrors: listTexts(true) };
  }

  /**
   * Reads the import path a go missing-package error is about: the package it names, else, for a
   * missing `go.mod` hash, which names a required module instead, the import spec on the line go
   * stopped at (G2), so a missing package of the tree's own module stays the code's error.
   *
   * @param error - the error, with its file and line.
   * @param treeDirectory - the tree the file is in.
   * @returns the import path, or `''` when the error names none and its line quotes none.
   */
  private async readImportPath(error: ITreeErrorLine, treeDirectory: string): Promise<string> {
    const [, namedPath] = goMissingPackagePattern.exec(error.text) ?? [];
    if (namedPath !== undefined || !error.text.includes(goModFileSumMessage)) {
      return namedPath ?? '';
    }
    const source = await readFile(join(treeDirectory, error.treePath), 'utf8').catch(() => '');
    const sourceLine = source.split('\n')[error.line - 1] ?? '';
    const [, importPath = ''] = goImportSpecPattern.exec(sourceLine) ?? [];
    return importPath;
  }

  /**
   * Lists the top-level Python modules a tree holds, so vetting can tell an unresolved local import
   * from a third-party one (G2 round 2, fix round 1): each directory and `.py` or `.pyi` file at its
   * root and under `src/`, a src layout's import root.
   *
   * @param command - the check, whose toolchain says whether its unresolved imports cascade.
   * @param treeDirectory - the tree.
   * @returns the names without extension, sorted and each once; empty for a check whose unresolved
   *   imports do not cascade, which needs none.
   */
  private async listTreeModuleNames(
    command: IToolCommand,
    treeDirectory: string,
  ): Promise<readonly string[]> {
    if (!importCascadingToolchains.includes(command.toolchain)) {
      return [];
    }
    const roots = [treeDirectory, join(treeDirectory, 'src')];
    const entries = await Promise.all(
      roots.map((root) => readdir(root, { withFileTypes: true }).catch(() => [])),
    );
    const names = entries
      .flat()
      .filter((entry) => entry.isDirectory() || /\.pyi?$/u.test(entry.name))
      .map((entry) => entry.name.replace(/\.pyi?$/u, ''));
    return [...new Set(names)].sort();
  }

  /**
   * Lists the tree's files a check's output names, so post-merge vetting can tell an error in
   * custom code from one in generated code (controller ruling of 2026-11-21).
   *
   * @param output - what the check printed.
   * @param workingDirectory - where it ran, which a relative path is relative to.
   * @param treeDirectory - the tree.
   * @returns each named file inside the tree, repo-relative with `/`, sorted and each once; a file
   *   outside the tree (a type package, a standard library) is left out.
   */
  private listFlaggedPaths(
    output: string,
    workingDirectory: string,
    treeDirectory: string,
  ): readonly string[] {
    const paths = [...output.replace(colourEscapePattern, '').matchAll(flaggedFilePattern)]
      .map(([, path = '']) => relative(treeDirectory, resolve(workingDirectory, path)))
      .filter((path) => path !== '' && !path.startsWith('..') && !isAbsolute(path))
      .map((path) => path.replaceAll('\\', '/'));
    return [...new Set(paths)].sort();
  }

  /**
   * Lists the errors a check's output prints inside the tree, each as `path: message` with the path
   * repo-relative and the position left out, so an error that only moved to another line is the
   * same error (G2).
   *
   * @param output - what the check printed.
   * @param workingDirectory - where it ran, which a relative path is relative to.
   * @param treeDirectory - the tree.
   * @returns the errors, each with its file and the line the checker named, sorted by text, a
   *   repeated error as many times as it is printed; warnings, notes and files outside the tree are
   *   left out.
   */
  private listErrorLines(
    output: string,
    workingDirectory: string,
    treeDirectory: string,
  ): readonly ITreeErrorLine[] {
    const lines = output.replace(colourEscapePattern, '').split('\n');
    const errors = lines.flatMap((line): ITreeErrorLine[] => {
      const [, path = '', tscLine, otherLine, message = ''] =
        errorLinePattern.exec(line.trim()) ?? [];
      const treePath = this.resolveTreePath(path, workingDirectory, treeDirectory);
      return treePath !== null && !notErrorMessagePattern.test(message)
        ? [{ text: `${treePath}: ${message}`, treePath, line: Number(tscLine ?? otherLine) }]
        : [];
    });
    return errors.sort((left, right) =>
      left.text < right.text ? -1 : Number(left.text > right.text),
    );
  }

  /**
   * Resolves a path a checker printed to the tree file it names.
   *
   * @param path - the path as printed, `''` when the line named none.
   * @param workingDirectory - where the check ran, which a relative path is relative to.
   * @param treeDirectory - the tree.
   * @returns the file, repo-relative with `/`, or `null` for no path or one outside the tree.
   */
  private resolveTreePath(
    path: string,
    workingDirectory: string,
    treeDirectory: string,
  ): string | null {
    const relativePath = relative(treeDirectory, resolve(workingDirectory, path));
    const isInTree = path !== '' && !relativePath.startsWith('..') && !isAbsolute(relativePath);
    return isInTree ? relativePath.replaceAll('\\', '/') : null;
  }

  /**
   * Chooses a target's type check: the first of its vetting commands whose toolchain resolves (pinned,
   * so a verdict never depends on the machine), else its writer's lint step.
   *
   * @param writer - the target's writer.
   * @param isOffline - whether the pinned pyright may not be installed.
   * @param collector - receives the Warning of a pinned pyright that could not be installed online.
   * @returns the check.
   * @throws ToolchainNotFoundException when no vetting command's toolchain is on the machine.
   * @throws CheckEnvironmentUnavailableException when pyright is not cached offline.
   * @throws Error, an internal fault, for a target with neither: every shipped target has one.
   */
  private async selectCheck(
    writer: ISdkTargetWriter,
    isOffline: boolean,
    collector: DiagnosticCollector,
  ): Promise<IVettingCheck> {
    const commands = integratedTreeCheckCommands.get(writer.target) ?? [];
    const lintCommand = writer.checkCommands.find(({ step }) => step === TargetCheckStep.lint);
    if (lintCommand !== undefined && commands.length === 0) {
      return { command: lintCommand };
    }
    const [lastCommand] = commands.slice(-1);
    if (lastCommand === undefined) {
      throw new Error(`The ${writer.target} target declares no type check to vet a merge with.`);
    }
    for (const command of commands) {
      const check = await this.resolveCheck(command, writer.target, isOffline, collector);
      if (check !== null) {
        return check;
      }
    }
    return { command: lastCommand };
  }

  /**
   * Resolves one vetting command on this machine. pyright is the pinned one, given the Python
   * toolchain's interpreter, so the packages it resolves come from the declared toolchain and not
   * from whichever `python` pyright finds itself (G2 round 2, P3); the runner adds `--pythonpath`.
   *
   * @param command - the vetting command.
   * @param target - the target the tree is of, for the Warning.
   * @param isOffline - whether the pinned pyright may not be installed.
   * @param collector - receives the `Toolchain/EnvironmentUnavailable` Warning when pyright's online
   *   install fails, so the next command vets instead (ruling on task 1350, Q5).
   * @returns the check; `null` when its toolchain is not on the machine, or, for pyright, no Python
   *   is or its online install failed.
   * @throws CheckEnvironmentUnavailableException when pyright is not cached offline.
   */
  private async resolveCheck(
    command: IToolCommand,
    target: string,
    isOffline: boolean,
    collector: DiagnosticCollector,
  ): Promise<IVettingCheck | null> {
    if (command.toolchain !== ToolchainKind.pyright) {
      return this.isToolchainPresent(command.toolchain) ? { command } : null;
    }
    if (!this.isToolchainPresent(ToolchainKind.python)) {
      return null;
    }
    try {
      const pyright = await this.pythonCheckEnvironmentService.ensurePyright(isOffline);
      const pythonInterpreter = this.toolchain.resolve(ToolchainKind.python);
      return { command, checkEnvironment: { pythonInterpreter, pyright } };
    } catch (error) {
      return this.recoverFromPyrightFailure(error, target, isOffline, collector);
    }
  }

  /**
   * Tells what a pinned pyright that could not be had means for the vet: with npm or node missing,
   * or its online install failed, the next command vets; the install failure also raises the
   * `Toolchain/EnvironmentUnavailable` Warning, as `build` does (ruling on task 1350, Q5).
   *
   * @param error - what `ensurePyright` threw.
   * @param target - the target the tree is of, for the Warning.
   * @param isOffline - whether the run is offline.
   * @param collector - receives the Warning.
   * @returns `null`, so the next command is tried.
   * @throws the error itself when pyright is not cached offline, or it is not a resolution failure.
   */
  private recoverFromPyrightFailure(
    error: unknown,
    target: string,
    isOffline: boolean,
    collector: DiagnosticCollector,
  ): null {
    if (error instanceof ToolchainNotFoundException) {
      return null;
    }
    const isInstallFailure =
      error instanceof CheckEnvironmentUnavailableException && !(isOffline && error.isCacheCold);
    if (!isInstallFailure) {
      throw error;
    }
    collector.add({
      code: error.diagnosticCode,
      severity: DiagnosticSeverity.warning,
      message: `The ${target} merged tree was not vetted with pyright, so mypy vets it: ${error.message}`,
      location: { spec: null, config: null, surface: null },
      target,
      fix: null,
    });
    return null;
  }

  /**
   * Tells whether a toolchain is on the machine.
   *
   * @param toolchain - the toolchain.
   * @returns whether it resolves.
   */
  private isToolchainPresent(toolchain: ToolchainKind): boolean {
    try {
      this.toolchain.resolve(toolchain);
      return true;
    } catch (error) {
      if (error instanceof ToolchainNotFoundException) {
        return false;
      }
      throw error;
    }
  }
}
