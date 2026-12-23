import { cliResultSchemaVersion, type IAdoptOutcome, shortHashLength } from '@stainlex/core';

import { OutputFormat } from '../enums/output-format.enum.js';
import type { IDiagnosticDisplay } from '../interfaces/i-diagnostic-display.js';
import type { IAdoptJsonPullRequest } from '../interfaces/i-adopt-json-pull-request.js';
import type { IAdoptJsonPush } from '../interfaces/i-adopt-json-push.js';
import type { IAdoptJsonReport } from '../interfaces/i-adopt-json-report.js';
import type { IAdoptJsonRollback } from '../interfaces/i-adopt-json-rollback.js';
import type { IAdoptionReviewRequest } from '../interfaces/i-adoption-review-request.js';
import type { DiagnosticsReporterService } from './diagnostics-reporter.service.js';

/**
 * Prints what `stainlex adopt` found and did (F46, F42), through the one reporter that writes to
 * stdout and stderr.
 *
 * @remarks
 * - `--format json` prints {@link IAdoptJsonReport}: the adoption report with the result schema's
 *   version in front, as `migrate` prints its own (`adoptResultSchema`).
 * - Any other format prints each finding, one line per step, the summary line, then the adoption
 *   report as Markdown.
 * - A reporter of its own, not a method of `DiagnosticsReporterService`, which is at the
 *   file-length cap.
 */
export class AdoptReporterService {
  /**
   * @param diagnosticsReporterService - the only writer to stdout and stderr.
   */
  constructor(private readonly diagnosticsReporterService: DiagnosticsReporterService) {}

  /**
   * Prints the outcome.
   *
   * @param outcome - the run, its report and what `--push`, `--resume` or `--rollback` did.
   * @param format - `--format`.
   * @param resumeCommand - the command that resumes this adoption, named when a push failed.
   * @param display - `--debug` and `--verbose`: each diagnostic's `detail`, and every Note rather than one line per Note code.
   */
  reportAdopt(
    outcome: IAdoptOutcome,
    format: OutputFormat,
    resumeCommand: string,
    display: IDiagnosticDisplay,
  ): void {
    const reporter = this.diagnosticsReporterService;
    if (format === OutputFormat.json) {
      const document: IAdoptJsonReport = {
        schemaVersion: cliResultSchemaVersion,
        ...outcome.report,
        push: this.toJsonPush(outcome.push),
        rollback: this.toJsonRollback(outcome.rollback),
      };
      reporter.writeOut(`${JSON.stringify(document, null, 2)}\n`);
      return;
    }
    reporter.reportAdopt(
      outcome,
      [...this.describeSteps(outcome), ...this.describeRemote(outcome, resumeCommand)],
      display,
    );
    reporter.writeOut(`\n${outcome.markdown}`);
  }

  /**
   * Words what steps 0 to 5 found.
   *
   * @param outcome - the run's step results and step 5's commits.
   * @returns the layout's variant and branch, the stlc cross-check line when there is one, the
   *   preconditions' manual steps, one line per rung, the regeneration's line when it was
   *   attempted, and the integration's line when step 5 ran.
   */
  private describeSteps(outcome: IAdoptOutcome): readonly string[] {
    const { layout, preconditions } = outcome.run;
    return [
      layout === null
        ? null
        : `Layout: ${layout.variant} (integrated branch ${layout.integratedBranch}).`,
      layout?.stlcCrossCheckLine ?? null,
      ...(preconditions?.manualSteps ?? []),
      ...this.describeInputs(outcome),
      this.describeIntegration(outcome),
    ].filter((line) => line !== null);
  }

  /**
   * Words the input-pinning ladder's trace and the regeneration.
   *
   * @param outcome - the run's step results.
   * @returns one line per rung, then the regeneration's line when it was attempted.
   */
  private describeInputs(outcome: IAdoptOutcome): readonly string[] {
    const { inputPinning, regeneration } = outcome.run;
    return [
      ...(inputPinning?.rungs ?? []).map(
        ({ rung, outcome: rungOutcome, detail }) =>
          `Inputs, rung ${String(rung)}: ${rungOutcome}. ${detail}.`,
      ),
      ...(regeneration === null ? [] : [`Regeneration: ${regeneration.detail}.`]),
    ];
  }

  /**
   * Words step 5.
   *
   * @param outcome - step 5's commits and the layout.
   * @returns the line, or `null` when step 5 did not run.
   */
  private describeIntegration(outcome: IAdoptOutcome): string | null {
    const { integration } = outcome;
    if (integration === null) {
      return null;
    }
    const g1 = integration.adoptedGenerated.slice(0, shortHashLength);
    const n1 = integration.adoptedIntegrated?.slice(0, shortHashLength) ?? null;
    return n1 === null
      ? `Integration: G1 ${g1} on generated; D conflicts in ${(integration.conflict?.conflictingPaths ?? []).join(', ')}, so it waits for the one adoption conflict review, which --push opens.`
      : `Integration: G1 ${g1} on generated and N1 ${n1}, in the scratch clone.`;
  }

  /**
   * Words what `--push` or `--rollback` changed on the remote.
   *
   * @param outcome - the push, its failure, or the rollback.
   * @param resumeCommand - the command that resumes this adoption.
   * @returns zero or one line.
   */
  private describeRemote(outcome: IAdoptOutcome, resumeCommand: string): readonly string[] {
    const { push, pushFailure, rollback } = outcome;
    if (pushFailure !== null) {
      return [
        `Push: stopped (${pushFailure.code}): ${pushFailure.message} The scratch clone and its record are kept, so run ${resumeCommand} once the cause is fixed.`,
      ];
    }
    if (push !== null) {
      return [
        `Push: ${push.pushedBranches.join(', ')} to ${push.remoteUrl}; ${this.describeRequest(push.reviewRequest, 'open')}.`,
      ];
    }
    if (rollback !== null) {
      const isReverting = rollback.revertRequest !== null;
      const request = rollback.revertRequest ?? rollback.closedRequest;
      return [
        `Rollback: generated reverted by ${rollback.generatedRevert.slice(0, shortHashLength)}; ${this.describeRequest(request, isReverting ? 'opened to revert N1' : 'closed')}.`,
      ];
    }
    return [];
  }

  /**
   * Names a PR and what happened to it.
   *
   * @param request - the PR, or `null`.
   * @param state - what happened to it.
   * @returns `PR <url or #id> <state>`, or `no PR`.
   */
  private describeRequest(request: IAdoptionReviewRequest, state: string): string {
    return request === null ? 'no PR' : `PR ${request.url ?? `#${request.id}`} ${state}`;
  }

  /**
   * Maps what `--push` sent into the JSON report.
   *
   * @param push - the push, or `null`.
   * @returns its JSON form, or `null`.
   */
  private toJsonPush(push: IAdoptOutcome['push']): IAdoptJsonPush | null {
    return push === null
      ? null
      : {
          remoteUrl: push.remoteUrl,
          pushedBranches: [...push.pushedBranches],
          pullRequest: this.toJsonPullRequest(push.reviewRequest),
        };
  }

  /**
   * Maps what `--rollback` reverted into the JSON report.
   *
   * @param rollback - the rollback, or `null`.
   * @returns its JSON form, or `null`.
   */
  private toJsonRollback(rollback: IAdoptOutcome['rollback']): IAdoptJsonRollback | null {
    return rollback === null
      ? null
      : {
          generatedRevert: rollback.generatedRevert,
          integratedRevert: rollback.integratedRevert,
          closedPullRequest: this.toJsonPullRequest(rollback.closedRequest),
          revertPullRequest: this.toJsonPullRequest(rollback.revertRequest),
        };
  }

  /**
   * Names a PR in the JSON report.
   *
   * @param request - the PR, or `null`.
   * @returns its identifier and web address, or `null`.
   */
  private toJsonPullRequest(request: IAdoptionReviewRequest): IAdoptJsonPullRequest | null {
    return request === null ? null : { id: request.id, url: request.url };
  }
}
