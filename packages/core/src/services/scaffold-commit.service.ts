import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { IScaffoldCommit, UserScaffoldService } from '@stainlex/repo';

import type { IIntegrationClone } from '../interfaces/i-integration-clone.js';
import type { IOwnedTargetOutput } from '../interfaces/i-owned-target-output.js';
import type { ScaffoldReportService } from './scaffold-report.service.js';

/**
 * Decides what a generated commit leaves to the user, for a target that owns only part of its
 * repository (M20 task 1552).
 */
export class ScaffoldCommitService {
  /**
   * @param userScaffoldService - finds the scaffold files the user's branch already has.
   * @param scaffoldReportService - reports them, as a plain build does.
   */
  constructor(
    private readonly userScaffoldService: UserScaffoldService,
    private readonly scaffoldReportService: ScaffoldReportService,
  ) {}

  /**
   * Resolves one target's scaffold against the user's branch. For a config branch that is
   * `integrated/<B>`, or its parent before the first integration.
   *
   * @param clone - the target's clone and its branches.
   * @param ownedOutput - what the build wrote, or `null` for an SDK target.
   * @param collector - receives the findings on the user's own scaffold files.
   * @returns the scaffold part of the generated commit's request; `null` for an SDK target.
   */
  async resolveScaffold(
    { target, outputPath, integratedBranch, configBranch }: IIntegrationClone,
    ownedOutput: IOwnedTargetOutput | null,
    collector: DiagnosticCollector,
  ): Promise<IScaffoldCommit | null> {
    if (ownedOutput === null) {
      return null;
    }
    const { ownedPaths, scaffoldFiles } = ownedOutput;
    const branches = [
      ...(configBranch === null ? [] : [configBranch.integratedBranch]),
      integratedBranch,
    ];
    const keptScaffolds = await this.userScaffoldService.findKept(
      outputPath,
      branches,
      scaffoldFiles,
    );
    this.scaffoldReportService.report(
      target,
      { keptScaffolds, halfWrittenScaffoldPaths: [] },
      collector,
    );
    return {
      ownedPaths,
      scaffoldPaths: scaffoldFiles.map(({ path }) => path),
      userScaffoldPaths: keptScaffolds.map(({ file }) => file.path),
    };
  }
}
