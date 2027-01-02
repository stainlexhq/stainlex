import { compareOrdinal, describeSurfaceChange } from '@stainlex/surface';

import {
  breakingChangeRowId,
  detectBreakingChangesWorkflow,
  generatedNotIntegratedCode,
  hostedServiceRows,
  publishWorkflowPrefix,
  publishWorkflowSuffix,
  registryTrustRowId,
  stainlessBotActiveCode,
} from '../constants/adoption-report.constant.js';
import { AdoptionCheckOutcome } from '../enums/adoption-check-outcome.enum.js';
import { AdoptionRungOutcome } from '../enums/adoption-rung-outcome.enum.js';
import { DriftClass } from '../enums/drift-class.enum.js';
import { HostedServiceStatus } from '../enums/hosted-service-status.enum.js';
import type { IAdoptionHostedService } from '../interfaces/i-adoption-hosted-service.js';
import type { IAdoptionInputPinning } from '../interfaces/i-adoption-input-pinning.js';
import type { IAdoptionPreconditionRow } from '../interfaces/i-adoption-precondition-row.js';
import type { IAdoptionReport } from '../interfaces/i-adoption-report.js';
import type { IAdoptionReportDrift } from '../interfaces/i-adoption-report-drift.js';
import type { IAdoptionReportInvariant } from '../interfaces/i-adoption-report-invariant.js';
import type { IAdoptionReportReleaseState } from '../interfaces/i-adoption-report-release-state.js';
import type { IAdoptionReportRequest } from '../interfaces/i-adoption-report-request.js';
import type { IClassifiedDriftPath } from '../interfaces/i-classified-drift-path.js';
import type { MigrationReportService } from './migration-report.service.js';
import { groupAcceptedChanges } from './accepted-drift-text.js';
import { renderAdoptionReport } from './adoption-report-text.js';

/**
 * Writes the adoption report (M7 design appendix §C): the layout, the preconditions, the pinning
 * trace, the drift by class, the invariant, the release state and H1 to H12, as data and then as
 * Markdown.
 *
 * @remarks
 * - The report adds nothing the run did not find. Findings are the run's diagnostics, already
 *   ordered by the collector and already past `diagnostics.ignored`; the verdict and the Markdown
 *   tables are `MigrationReportService`'s, so `migrate` and `adopt` read alike.
 * - **Hunk counts** (coordinator rulings, task 621): drift is classified per file, so every hunk
 *   of a file is counted in that file's class. A hunk on a path the drift did not classify is
 *   counted as public, because in doubt a change is public.
 * - Nothing here reads the clock, the environment or the file system, and every list has a fixed
 *   order, so two runs over the same inputs write the same bytes (P3). Markdown uses LF only.
 */
export class AdoptionReportService {
  /**
   * @param migrationReportService - writes the verdict, the findings rows and the Markdown tables.
   */
  constructor(private readonly migrationReportService: MigrationReportService) {}

  /**
   * Assembles the report.
   *
   * @param request - the run's step results and its final diagnostics.
   * @returns every section and the verdict.
   */
  build(request: IAdoptionReportRequest): IAdoptionReport {
    const { run, diagnostics } = request;
    const { layout } = run;
    return {
      layout:
        layout === null
          ? null
          : {
              variant: layout.variant,
              integratedBranch: layout.integratedBranch,
              stlcCrossCheckLine: layout.stlcCrossCheckLine,
            },
      preconditions: this.toPreconditionRows(request),
      manualSteps: run.preconditions?.manualSteps ?? [],
      pinning: run.inputPinning,
      drift: this.toDrift(request),
      invariant: this.toInvariant(request),
      releaseState: this.toReleaseState(request),
      hostedServices: this.toHostedServices(request),
      findings: diagnostics.map((diagnostic) =>
        this.migrationReportService.toFinding(diagnostic, new Map()),
      ),
      result: this.migrationReportService.toResult(diagnostics, false),
    };
  }

  /**
   * Writes the report as Markdown, for people.
   *
   * @param report - the assembled report.
   * @returns the document: a title and one `##` section per part, ending in the result line and
   *   one line feed.
   */
  renderMarkdown(report: IAdoptionReport): string {
    return renderAdoptionReport(report, this.migrationReportService);
  }

  /** Preconditions 1 to 4, each held, failed or not run. */
  private toPreconditionRows(request: IAdoptionReportRequest): IAdoptionPreconditionRow[] {
    const { preconditions, inputPinning } = request.run;
    const raised = (code: string): string | null =>
      request.diagnostics.find((diagnostic) => diagnostic.code === code)?.message ?? null;
    const checks: ReadonlyArray<readonly [string, boolean, string | null]> = [
      ['Stainless is frozen', preconditions !== null, raised(stainlessBotActiveCode)],
      [
        'Every generated commit is integrated',
        preconditions !== null,
        raised(generatedNotIntegratedCode),
      ],
      ['The inputs are pinned', inputPinning !== null, this.describeUnpinned(inputPinning)],
      [
        'The working tree is clean and the integrated branch matches the mirror',
        preconditions !== null,
        preconditions?.refusal?.message ?? null,
      ],
    ];
    return checks.map(([name, didRun, detail], index) => ({
      number: index + 1,
      name,
      outcome: this.toOutcome(didRun, detail),
      detail,
    }));
  }

  /** Why the inputs are not pinned: the failed rungs, or a plain sentence; `null` when pinned or not run. */
  private describeUnpinned(inputPinning: IAdoptionInputPinning | null): string | null {
    if (inputPinning === null || inputPinning.isPinned) {
      return null;
    }
    const failedRungs = inputPinning.rungs
      .filter(({ outcome }) => outcome === AdoptionRungOutcome.failed)
      .map(({ rung, detail }) => `Rung ${String(rung)}: ${detail}`);
    return failedRungs.length === 0 ? 'The inputs are not pinned' : failedRungs.join('; ');
  }

  /** Not run when the step did not run, failed when it left a detail, else passed. */
  private toOutcome(didRun: boolean, detail: string | null): AdoptionCheckOutcome {
    if (!didRun) {
      return AdoptionCheckOutcome.notRun;
    }
    return detail === null ? AdoptionCheckOutcome.passed : AdoptionCheckOutcome.failed;
  }

  /** The drift section: counts by class, then the public items, blocking and accepted. */
  private toDrift(request: IAdoptionReportRequest): IAdoptionReportDrift | null {
    const { drift, driftHunks } = request;
    if (drift === null) {
      return null;
    }
    const hunkCounts = new Map<string, number>();
    for (const { path } of driftHunks) {
      hunkCounts.set(path, (hunkCounts.get(path) ?? 0) + 1);
    }
    const classified = new Set(drift.paths.map(({ path }) => path));
    const unclassified: IClassifiedDriftPath[] = [...hunkCounts.keys()]
      .filter((path) => !classified.has(path))
      .sort(compareOrdinal)
      .map((path) => ({ path, driftClass: DriftClass.publicSurface }));
    const paths = [...drift.paths, ...unclassified];
    return {
      classes: Object.values(DriftClass).map((driftClass) => {
        const inClass = paths.filter((entry) => entry.driftClass === driftClass);
        return {
          driftClass,
          fileCount: inClass.length,
          hunkCount: inClass.reduce((total, { path }) => total + (hunkCounts.get(path) ?? 0), 0),
        };
      }),
      publicItems: [
        ...drift.surfaceChanges.map((change) => describeSurfaceChange(change)),
        ...drift.parityDifferences.map(
          ({ subject, check, detail }) => `${subject} (${check}): ${detail}`,
        ),
      ],
      acceptedItems: groupAcceptedChanges(drift.acceptedChanges),
      hasPublicDrift: drift.hasPublicDrift || unclassified.length > 0,
    };
  }

  /** The invariant section: the verdict, the paths and the hunk counts. */
  private toInvariant(request: IAdoptionReportRequest): IAdoptionReportInvariant | null {
    const { invariant } = request;
    if (invariant === null) {
      return null;
    }
    return {
      isHeld: invariant.isHeld,
      driftMismatchPaths: invariant.driftMismatchPaths,
      customCodeChangedPaths: invariant.customCodeChangedPaths,
      exemptHunkCount: invariant.exemptHunks.length,
      absorbedHunkCount: invariant.absorbedHunks.length,
    };
  }

  /** The release-state section, with each open PR marked stale or not. */
  private toReleaseState(request: IAdoptionReportRequest): IAdoptionReportReleaseState | null {
    const { releaseState, openReleasePullRequests } = request;
    if (releaseState === null) {
      return null;
    }
    return {
      version: releaseState.version,
      hasConfig: releaseState.config !== null,
      openPullRequests: openReleasePullRequests.map(({ id, title }) => ({
        id,
        title,
        isStale: releaseState.stalePullRequestIds.includes(id),
      })),
    };
  }

  /**
   * H1 to H12, with H5 compared by publish workflow file names before and after adoption, and H12
   * marked verified when the layout already holds the breaking-change workflow. Every other row
   * keeps its default mark.
   */
  private toHostedServices(request: IAdoptionReportRequest): IAdoptionHostedService[] {
    const hasDetectionWorkflow =
      request.run.layout?.workflows.includes(detectBreakingChangesWorkflow) ?? false;
    return hostedServiceRows.map((row) => {
      if (row.id === breakingChangeRowId && hasDetectionWorkflow) {
        return {
          ...row,
          status: HostedServiceStatus.verified,
          detail: `Detected: ${detectBreakingChangesWorkflow} is among the repository's workflows.`,
        };
      }
      return row.id === registryTrustRowId ? this.compareRegistryTrust(row, request) : row;
    });
  }

  /**
   * Marks H5 by comparing the publish workflow file names the layout read before adoption with the
   * names read after it. Nothing is assumed: with no names read after, or no publish workflow
   * before, the row stays *manual* and says what was not checked.
   */
  private compareRegistryTrust(
    row: IAdoptionHostedService,
    request: IAdoptionReportRequest,
  ): IAdoptionHostedService {
    const isPublishWorkflow = (name: string): boolean =>
      name.startsWith(publishWorkflowPrefix) && name.endsWith(publishWorkflowSuffix);
    const before = (request.run.layout?.workflows ?? []).filter(isPublishWorkflow);
    const after = request.workflowNamesAfter;
    if (after === undefined) {
      return {
        ...row,
        detail: `${row.detail} UNCONFIRMED: the workflow names after adoption were not read, so nothing was compared.`,
      };
    }
    if (before.length === 0) {
      return {
        ...row,
        detail: `${row.detail} UNCONFIRMED: no ${publishWorkflowPrefix}*${publishWorkflowSuffix} workflow was found before adoption, so nothing was compared.`,
      };
    }
    const missing = before.filter((name) => !after.includes(name)).sort(compareOrdinal);
    if (missing.length > 0) {
      return {
        ...row,
        status: HostedServiceStatus.failed,
        detail: `Renamed or removed by adoption: ${missing.join(', ')}. A trusted publisher names the workflow file, so publishing breaks until the registry is updated.`,
      };
    }
    return {
      ...row,
      status: HostedServiceStatus.verified,
      detail: `Unchanged: ${[...before].sort(compareOrdinal).join(', ')} before and after adoption. The environment and the token secrets are not checked here (runbook step 18).`,
    };
  }
}
