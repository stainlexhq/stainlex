import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { DiagnosticCollector } from '@stainlex/diagnostics';
import { mockServerHost, testBaseUrlVariable } from '@stainlex/sdk-model';
import { ArtefactKind, TargetCheckStep } from '@stainlex/writer-kit';

import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { ITargetCheckParts } from '../interfaces/i-target-check-parts.js';
import type { ITargetCheckRequest } from '../interfaces/i-target-check-request.js';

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
   * Writes the target's check-only configs into a new directory outside the SDK's tree, runs the
   * checks with it, and deletes it afterwards, whatever happened.
   *
   * @param request - the target, the SDK model, the prepared SDK, the mock server's spec, the README
   *   and whether the test step is skipped.
   * @param collector - receives a failed step's diagnostic, and each README block's that does not
   *   type-check.
   * @returns `passed` when every step that ran passed, `failed` when one did not, and `notChecked`
   *   when the target's toolchain is not found: its checks are then not run, one `Toolchain/NotFound` Warning is raised and the SDK is
   *   written (H-17 (a)).
   * @remarks
   * - The checks run from the config directory, where `tsc -p tsconfig.json` and `jest` find the
   *   check-only configs, which point them back at the SDK. A target with no check-only configs
   *   is checked from the SDK itself.
   * - The directory comes from `mkdtemp`, which creates it exclusively under a fresh name. Its name
   *   never reaches the output, so it does not go through `IRandom`.
   * - Deleting it is best effort: a leftover in the operating system's temp directory is clutter,
   *   and must not hide the check's own outcome.
   */
  async check(
    request: ITargetCheckRequest,
    collector: DiagnosticCollector,
  ): Promise<TargetCheckOutcome> {
    const { selectedTarget, model, sdkPath } = request;
    if (
      this.parts.checkCommandRunnerService.reportMissingToolchain(
        selectedTarget.writer.target,
        collector,
      )
    ) {
      return TargetCheckOutcome.notChecked;
    }
    const configDirectory = await mkdtemp(join(tmpdir(), checkDirectoryPrefix));
    try {
      const configFiles = selectedTarget.writer.buildCheckConfigFiles(model, {
        sdkPath,
        configDirectory,
        resolvePackageDirectory: (packageName) =>
          this.parts.checkCommandRunnerService.resolveInstalledPath(
            selectedTarget.writer.target,
            packageName,
          ),
      });
      for (const file of configFiles) {
        await writeFile(join(configDirectory, file.path), file.content, 'utf8');
      }
      const isPassed = await this.runChecks(
        request,
        configFiles.length === 0 ? sdkPath : configDirectory,
        collector,
      );
      return isPassed ? TargetCheckOutcome.passed : TargetCheckOutcome.failed;
    } finally {
      await rm(configDirectory, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  /**
   * Runs the lint step, then the README block check, then the test step against a mock server,
   * unless the tests are skipped.
   *
   * @param request - the target, its README and whether the test step is skipped.
   * @param workingDirectory - where the check commands run.
   * @param collector - receives a failed step's diagnostic and each failing README block's.
   * @returns `true` when every step that ran passed.
   * @remarks
   * Under `--skip-tests` the run ends after a passing lint step and the README check; the build
   * raises the `Build/TestsSkipped` Note once the output is committed. No mock server is started,
   * and a failed lint still fails the build.
   */
  private async runChecks(
    request: ITargetCheckRequest,
    workingDirectory: string,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const { target, readmeCheckCommand } = request.selectedTarget.writer;
    const { checkCommandRunnerService } = this.parts;
    const lintPassed = await checkCommandRunnerService.run(
      { target, step: TargetCheckStep.lint, workingDirectory, environment: {} },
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
          model: request.model,
          readmeContent,
          workingDirectory,
          command: readmeCheckCommand,
        },
        collector,
      );
    }
    return this.runTestStep(request, workingDirectory, collector);
  }

  /**
   * Runs the test step, against a mock server on the SDK's mock spec when the target writes one.
   *
   * @param request - the target, its writer and whether the test step is skipped.
   * @param workingDirectory - where the test command runs.
   * @param collector - receives the failed step's diagnostic.
   * @returns `true` when the step is skipped, declares no command, or passes.
   * @remarks
   * The mock is started only on a mock spec the target wrote (`ArtefactKind.mockSpec`): a writer
   * whose profile writes none runs its tests with no mock, never on a file that does not exist.
   */
  private async runTestStep(
    request: ITargetCheckRequest,
    workingDirectory: string,
    collector: DiagnosticCollector,
  ): Promise<boolean> {
    const { writer } = request.selectedTarget;
    const hasTestCommand = writer.checkCommands.some(({ step }) => step === TargetCheckStep.test);
    if (request.isTestStepSkipped || !hasTestCommand) {
      return true;
    }
    const testStep = { target: writer.target, step: TargetCheckStep.test, workingDirectory };
    const { writtenArtefacts } = writer.languageProfile.artefactSupport;
    if (!writtenArtefacts.includes(ArtefactKind.mockSpec)) {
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
