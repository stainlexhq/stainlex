import { join } from 'node:path';

import {
  DiagnosticSeverity,
  type IChildProcessOutcome,
  type IProjectCheck,
  type IProjectCheckContext,
  type IProjectCheckFinding,
  type IProjectCheckResult,
  ToolchainKind,
} from '@stainlex/writer-kit';

import {
  docsBuiltSitePath,
  docsCheckEnvironment,
  docsCheckedSummaries,
  docsOfflineEnvironment,
  docsVerifyScriptPath,
} from '../constants/docs-site-check.constant.js';
import type { IDocsPackageManager } from '../interfaces/i-docs-package-manager.js';
import type { DocsCheckFindingService } from './docs-check-finding.service.js';
import type { DocsInstallAdviceService } from './docs-install-advice.service.js';
import type { DocsPackageManagerService } from './docs-package-manager.service.js';
import type { NpmInstallStateService } from './npm-install-state.service.js';

/**
 * Checks the user's docs site after a build (M20 task 1553, D226): installs it, builds it, and runs the
 * runtime's `verify.mjs` over the result.
 *
 * @remarks
 * - An install never changes a lockfile the user has, in the site or in the root of a workspace it is in. With
 *   none, as on the first build, it is a plain install, which writes one for the user to commit.
 * - `--skip-tests` skips the install and the build. The samples are still parsed, and a `dist/` left by an
 *   earlier build is not looked at: it is older than the `sdk.json` it would be compared with.
 * - Under `--offline` an install that fails is a Warning and the site is not checked, as a package that is
 *   not in the cache is no fault of the site.
 * - No Node version is looked at: stainlex itself needs a later one than Astro does.
 */
export class DocsSiteCheckService implements IProjectCheck {
  /**
   * @param docsPackageManagerService - finds the site's package manager.
   * @param npmInstallStateService - tells whether npm's install is still current.
   * @param docsCheckFindingService - describes what failed.
   * @param docsInstallAdviceService - explains an install that left the site without its packages.
   */
  constructor(
    private readonly docsPackageManagerService: DocsPackageManagerService,
    private readonly npmInstallStateService: NpmInstallStateService,
    private readonly docsCheckFindingService: DocsCheckFindingService,
    private readonly docsInstallAdviceService: DocsInstallAdviceService,
  ) {}

  /** {@inheritDoc IProjectCheck.check} */
  async check(context: IProjectCheckContext): Promise<IProjectCheckResult> {
    if (context.isTestStepSkipped) {
      return this.verify(context, [], docsCheckedSummaries.samplesOnly);
    }
    const packageManager = await this.docsPackageManagerService.resolve(context);
    if (packageManager === null) {
      return this.toUnchecked(
        'it is installed with Bun, which the check does not run',
        "Build it yourself in the site's folder: bun install, then bun run build",
      );
    }
    const startedAt = context.clock.now().getTime();
    const stopped =
      (await this.install(context, packageManager)) ?? (await this.build(context, packageManager));
    return (
      stopped ??
      this.verify(
        context,
        [docsBuiltSitePath, `--built-after=${String(startedAt)}`],
        docsCheckedSummaries.site,
      )
    );
  }

  /** Installs the site; `null` when it is installed. */
  private async install(
    context: IProjectCheckContext,
    { name, toolchain, installArgs, isLockfileFrozen, installRoot }: IDocsPackageManager,
  ): Promise<IProjectCheckResult | null> {
    if (name === 'npm' && (await this.npmInstallStateService.isCurrent(context, installRoot))) {
      return null;
    }
    const outcome = await this.run(context, toolchain, installArgs);
    if (this.isPassed(outcome)) {
      return null;
    }
    if (context.isOffline) {
      return this.toUnchecked(
        '--offline found not every package in the package cache',
        `Build once without --offline, or run \`${name} install\` in the site's folder`,
      );
    }
    const command = [name, ...installArgs].join(' ');
    return this.toFailure(
      `The packages of the docs site could not be installed: \`${command}\` failed`,
      outcome,
      isLockfileFrozen
        ? `If the lockfile does not match package.json, run \`${name} install\` in the site's folder and commit the lockfile. Then build again.`
        : `Run \`${command}\` in the site's folder, fix what it reports, and build again.`,
    );
  }

  /** Builds the site; `null` when it is built. */
  private async build(
    context: IProjectCheckContext,
    { name, toolchain }: IDocsPackageManager,
  ): Promise<IProjectCheckResult | null> {
    const outcome = await this.run(context, toolchain, ['run', 'build']);
    if (this.isPassed(outcome)) {
      return null;
    }
    const advice = await this.docsInstallAdviceService.explainMissingAstro(context);
    const fix = context.isOffline
      ? 'Fix the site, or bring back the earlier src/stainlex/ with git. Under --offline a page that fetches something fails: build without it.'
      : 'Fix the site, or bring back the earlier src/stainlex/ with git, and build again.';
    return this.toFailure(
      `The docs site does not build: \`${name} run build\` failed`,
      outcome,
      advice === '' ? fix : `${advice} Then run \`${name} install\` and build again.`,
    );
  }

  /**
   * Runs the runtime's own check, over the built site when one is named. An empty `--bash=` says that there is no
   * bash: without it the script would take the one on `PATH`, which on Windows can be the WSL launcher.
   */
  private async verify(
    context: IProjectCheckContext,
    siteArgs: readonly string[],
    checkedSummary: string,
  ): Promise<IProjectCheckResult> {
    const bash = context.findToolchain(ToolchainKind.bash);
    const outcome = await this.run(context, ToolchainKind.nodePackage, [
      join(context.projectPath, docsVerifyScriptPath),
      ...siteArgs,
      `--bash=${bash ?? ''}`,
    ]);
    const findings = this.docsCheckFindingService.readVerification(outcome);
    // A Note, unlike the Error of the same code, is a site that was built to another folder.
    const isSiteMissing = findings.some(
      ({ code, severity }) =>
        code === 'Docs/IntegrationMissing' && severity === DiagnosticSeverity.note,
    );
    return {
      findings,
      uncheckedReason: null,
      checkedSummary: isSiteMissing ? docsCheckedSummaries.siteElsewhere : checkedSummary,
    };
  }

  private run(
    context: IProjectCheckContext,
    toolchain: ToolchainKind,
    args: readonly string[],
  ): Promise<IChildProcessOutcome> {
    return context.run({
      toolchain,
      args,
      environment: {
        ...docsCheckEnvironment,
        ...(context.isOffline ? docsOfflineEnvironment : {}),
      },
    });
  }

  private isPassed({ exitCode, timedOut }: IChildProcessOutcome): boolean {
    return exitCode === 0 && !timedOut;
  }

  private toFailure(
    problem: string,
    outcome: IChildProcessOutcome,
    fix: string,
  ): IProjectCheckResult {
    const finding = this.docsCheckFindingService.toBuildFailure(problem, outcome, fix);
    return { findings: [finding], uncheckedReason: null };
  }

  /** Reports a site that was written and could not be checked. */
  private toUnchecked(reason: string, fix: string): IProjectCheckResult {
    const finding: IProjectCheckFinding = {
      code: 'Toolchain/NotFound',
      severity: DiagnosticSeverity.warning,
      message: `The docs site was written but not checked: ${reason}.`,
      fix: `${fix}.`,
    };
    return { findings: [finding], uncheckedReason: reason };
  }
}
