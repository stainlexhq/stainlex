import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { DiagnosticCollector } from '@stainlex/diagnostics';
import { mockServerHost, testBaseUrlVariable } from '@stainlex/sdk-model';
import { ArtefactKind, isSdkTargetWriter, TargetCheckStep } from '@stainlex/writer-kit';

import { checkEnvironmentToolchains } from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentState } from '../enums/check-environment-state.enum.js';
import type { ICheckEnvironment } from '../interfaces/i-check-environment.js';
import type { ICheckRun } from '../interfaces/i-check-run.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { ITargetCheckResult } from '../interfaces/i-target-check-result.js';
import type { ITargetCheckParts } from '../interfaces/i-target-check-parts.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';
import { listSdkCheckCommands } from './list-sdk-check-commands.function.js';

/** The name prefix of the directory, in the operating system's temp directory, a check runs from. */
const checkDirectoryPrefix = 'stainlex-check-';

/**
 * Checks one prepared target: its lint step, the type-check of each README block, and its test step
 * against a mock server, all run from a check-only directory outside the SDK's tree (F35, F34
 * Gate TS-6; ruling G42).
 *
 * @remarks
 * - The test step is skipped when the lint step fails: a test run over code that does not compile
 *   only repeats the same finding. So is the README check, whose units import that code.
 * - A README block that does not type-check is reported, but does not fail the checks: the target
 *   is still written, and the build reports failing on the Error (OD-61).
 * - The checks run from a new directory outside the SDK's tree that holds the target's check-only
 *   configs, which give the toolchain to the checks by absolute path from stainlex's installation
 *   (ruling G42). A build therefore works wherever the SDK is written, with no `node_modules` above
 *   it, and nothing is ever linked into the SDK's tree.
 */
export class TargetCheckService {
  /**
   * @param parts - the check runner, the README block check and the mock server.
   */
  constructor(private readonly parts: ITargetCheckParts) {}

  /**
   * Prepares the target's check environment, then runs its checks, unless they cannot run.
   *
   * @param request - the target, the SDK model, the prepared SDK, the mock server's spec, the README,
   *   whether the test step is skipped and whether the build is offline.
   * @param collector - receives a failed step's diagnostic, each README block's that does not
   *   type-check, and the Warning or Error of a toolchain or environment that could not be had.
   * @returns `passed` when every step that ran passed, `failed` when one did not or an offline
   *   environment is cold, and `notChecked`, with the reason, when a toolchain or environment could not
   *   be had: its checks are then not run and the SDK is written (H-17 (a)).
   * @remarks
   * - The package a target writes beside its SDK (`CheckWorkspaceService`) is checked last. What it finds is reported and
   *   does not change the outcome: the SDK is written.
   * - A target with a project check is checked by that alone (`ProjectCheckService`).
   * - A Python target's checks run in the environment `PythonCheckEnvironmentService` prepares, held
   *   until they end (M18 task 1350).
   * - A toolchain or check environment that cannot be had raises one Warning; the checks are not run
   *   and the SDK is written (H-17 (a)). Only a check environment that `--offline` finds cold fails
   *   the target (ruling on task 1350, Q5).
   */
  async check(
    request: ITargetCheckRequest,
    collector: DiagnosticCollector,
  ): Promise<ITargetCheckResult> {
    const { writer } = request.selectedTarget;
    if (writer.projectCheck !== undefined) {
      return this.parts.projectCheckService.check(request, writer.projectCheck, collector);
    }
    const lease = await this.parts.pythonCheckEnvironmentService.prepare(
      { writer, sdkPath: request.sdkPath, isOffline: request.isOffline },
      collector,
    );
    try {
      if (lease.state === CheckEnvironmentState.unavailable) {
        return { outcome: TargetCheckOutcome.failed, uncheckedReason: null };
      }
      const providedToolchains = lease.environment === null ? [] : checkEnvironmentToolchains;
      const uncheckedReason =
        lease.uncheckedReason ??
        this.parts.checkCommandRunnerService.reportMissingToolchain(
          writer.target,
          request.model,
          collector,
          providedToolchains,
        );
      if (uncheckedReason !== null) {
        return { outcome: TargetCheckOutcome.notChecked, uncheckedReason };
      }
      return await this.checkPrepared(request, lease.environment ?? undefined, collector);
    } finally {
      await lease.release();
    }
  }

  /**
   * Checks a target whose toolchain and environment are there: the SDK, and when it passed the package beside it.
   *
   * @param request - the target, the SDK model and the prepared SDK.
   * @param checkEnvironment - the target's check environment, absent when it needs none.
   * @param collector - receives the checks' diagnostics.
   * @returns `failed` when the SDK's checks failed; else `passed`, with a note when the package's check did not pass.
   */
  private async checkPrepared(
    request: ITargetCheckRequest,
    checkEnvironment: ICheckEnvironment | undefined,
    collector: DiagnosticCollector,
  ): Promise<ITargetCheckResult> {
    if (!(await this.checkFromConfigDirectory(request, checkEnvironment, collector))) {
      return { outcome: TargetCheckOutcome.failed, uncheckedReason: null };
    }
    const packageCheckNote = await this.parts.checkWorkspaceService.check(request, collector);
    return {
      outcome: TargetCheckOutcome.passed,
      uncheckedReason: null,
      ...(packageCheckNote === null ? {} : { packageCheckNote }),
    };
  }

  /**
   * Writes the target's check-only configs into a new directory outside the SDK's tree, runs the
   * checks with it, and deletes it afterwards, whatever happened.
   *
   * @param request - the target, the SDK model and the prepared SDK.
   * @param checkEnvironment - the target's check environment, absent when it needs none.
   * @param collector - receives the checks' diagnostics.
   * @returns `true` when every step that ran passed.
   * @remarks
   * - The checks run from the config directory, where `tsc -p tsconfig.json` and `jest` find the
   *   check-only configs, which point them back at the SDK. A target with no check-only configs
   *   is checked from the SDK itself.
   * - The directory comes from `mkdtemp`, which creates it exclusively under a fresh name. Its name
   *   never reaches the output, so it does not go through `IRandom`.
   * - Deleting it is best effort: a leftover in the operating system's temp directory is clutter,
   *   and must not hide the check's own outcome.
   */
  private async checkFromConfigDirectory(
    request: ITargetCheckRequest,
    checkEnvironment: ICheckEnvironment | undefined,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const { selectedTarget, model, sdkPath } = request;
    const { writer } = selectedTarget;
    const configDirectory = await mkdtemp(join(tmpdir(), checkDirectoryPrefix));
    try {
      const configFiles = isSdkTargetWriter(writer)
        ? writer.buildCheckConfigFiles(model, {
            sdkPath,
            configDirectory,
            resolvePackageDirectory: (packageName) =>
              this.parts.checkCommandRunnerService.resolveInstalledPath(writer.target, packageName),
            resolveDependencyOutputPath: (target) => request.resolveDependencyOutputPath(target),
          })
        : [];
      for (const file of configFiles) {
        await writeFile(join(configDirectory, file.path), file.content, 'utf8');
      }
      const workingDirectory = configFiles.length === 0 ? sdkPath : configDirectory;
      const run = {
        workingDirectory,
        checkEnvironment,
        checkPaths: { sdkPath, configDirectory },
        earlierDependencies: request.earlierDependencies ?? [],
      };
      const isPassed = await this.runChecks(request, run, collector);
      if (isPassed && isSdkTargetWriter(writer)) {
        await this.parts.snippetCheckService.check(
          {
            writer,
            model,
            sdkPath,
            configDirectory,
            resolveDependencyOutputPath: (target) => request.resolveDependencyOutputPath(target),
            checkEnvironment,
          },
          collector,
        );
      }
      return isPassed;
    } finally {
      await rm(configDirectory, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Runs the lint step, then the README block check, then the test step against a mock server,
   * unless the tests are skipped.
   *
   * @param request - the target, its README and whether the test step is skipped.
   * @param run - where the check commands run, and with what.
   * @param collector - receives a failed step's diagnostic and each failing README block's.
   * @returns `true` when every step that ran passed.
   * @remarks
   * Under `--skip-tests` the run ends after a passing lint step and the README check; the build
   * raises the `Build/TestsSkipped` Note once the output is committed. No mock server is started,
   * and a failed lint still fails the build.
   */
  private async runChecks(
    request: ITargetCheckRequest,
    run: ICheckRun,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const { writer } = request.selectedTarget;
    const { target } = writer;
    const { model } = request;
    const readmeCheckCommand = isSdkTargetWriter(writer) ? writer.readmeCheckCommand : null;
    const { checkCommandRunnerService } = this.parts;
    const lintPassed = await checkCommandRunnerService.run(
      { target, model, step: TargetCheckStep.lint, environment: {}, ...run },
      collector,
    );
    if (!lintPassed) {
      return false;
    }
    // Only a writer that declares a README check has its README's blocks checked, from its
    // check-only directory, where its own configs compile the units (OD-61).
    const { readmeContent } = request;
    if (readmeContent !== null && readmeCheckCommand !== null) {
      await this.parts.readmeBlockCheckService.check(
        {
          target,
          model,
          readmeContent,
          workingDirectory: run.workingDirectory,
          command: readmeCheckCommand,
        },
        collector,
      );
    }
    return this.runTestStep(request, run, collector);
  }

  /**
   * Runs the test step, against a mock server on the SDK's mock spec when the target writes one.
   *
   * @param request - the target, its writer and whether the test step is skipped.
   * @param run - where the test command runs, and with what.
   * @param collector - receives the failed step's diagnostic.
   * @returns `true` when the step is skipped, declares no command, or passes.
   * @remarks
   * The mock is started only on a mock spec the target wrote (`ArtefactKind.mockSpec`): a writer
   * whose profile writes none runs its tests with no mock, never on a file that does not exist.
   */
  private async runTestStep(
    request: ITargetCheckRequest,
    run: ICheckRun,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const { writer } = request.selectedTarget;
    const { model } = request;
    const hasTestCommand = listSdkCheckCommands(writer, model, TargetCheckStep.test).length > 0;
    if (request.isTestStepSkipped || !hasTestCommand) {
      return true;
    }
    const testStep = {
      target: writer.target,
      model,
      step: TargetCheckStep.test,
      ...run,
    };
    const isMockSpecWritten =
      isSdkTargetWriter(writer) &&
      writer.languageProfile.artefactSupport.writtenArtefacts.includes(ArtefactKind.mockSpec);
    if (!isMockSpecWritten || request.mockSpecPath === null) {
      return this.parts.checkCommandRunnerService.run({ ...testStep, environment: {} }, collector);
    }
    const mockServerHandle = await this.parts.mockServer.start(
      request.mockSpecPath,
      await this.findFreePort(),
    );
    try {
      return await this.parts.checkCommandRunnerService.run(
        { ...testStep, environment: { [testBaseUrlVariable]: mockServerHandle.baseUrl } },
        collector,
      );
    } finally {
      await mockServerHandle.stop();
    }
  }

  /**
   * Asks the operating system for a free port on the mock server's host.
   *
   * @returns the port, already released for the mock server to bind.
   */
  private async findFreePort(): Promise<number> {
    const probe = createServer();
    await new Promise<void>((resolve, reject) => {
      probe.once('error', reject);
      probe.listen(0, mockServerHost, resolve);
    });
    // Node types `address()` for every kind of server; after `listen` on a TCP port it is always an
    // `AddressInfo` (a string means a pipe, `null` an unbound server).
    const { port } = probe.address() as AddressInfo;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    return port;
  }
}
