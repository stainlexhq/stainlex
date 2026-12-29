import { matchesSchemaDescription } from '../constants/monitor-defaults.constant.js';
import {
  slackFailedColor,
  slackFieldTitles,
  slackNotAvailable,
  slackNotRunColor,
  slackPassedColor,
  slackStatusLabels,
} from '../constants/slack-message.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICardCounts } from '../interfaces/i-card-counts.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorAssertionResult } from '../interfaces/i-monitor-assertion-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { ISlackAttachment } from '../interfaces/i-slack-attachment.js';
import type { ISlackField } from '../interfaces/i-slack-field.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';
import { SlackFailureDetailService } from './slack-failure-detail.service.js';
import { SlackTextService } from './slack-text.service.js';

/**
 * Builds the Slack attachment of one check: its colour, title, eight short fields and, when it failed, the failure
 * detail (design §6, the 2026-12-11 card layout).
 */
export class SlackCardService {
  constructor(
    private readonly details: SlackFailureDetailService = new SlackFailureDetailService(),
    private readonly text: SlackTextService = new SlackTextService(),
  ) {}

  /**
   * Whether a check's card shows red: it failed or was skipped, and a skipped check fails the run.
   *
   * @param check - the check's result.
   * @returns `false` when it passed, and when the run did not reach it.
   */
  isFailed(check: IMonitorCheckResult): boolean {
    return (
      check.status === MonitorCheckStatus.failed || check.status === MonitorCheckStatus.skipped
    );
  }

  /**
   * Builds one check's card.
   *
   * @param check - the check's result.
   * @param transition - what changed for the check since the previous run; `undefined` when nothing did.
   * @param label - the run's label, the title's prefix.
   * @param links - the run's environment and runner.
   * @returns red with the failure detail for a failed check; green for a passed or recovered one; grey for one not run.
   */
  buildCard(
    check: IMonitorCheckResult,
    transition: ICheckTransition | undefined,
    label: string,
    links: ISlackRunLinks,
  ): ISlackAttachment {
    const fields = this.buildFields(check, this.describeStatus(check, transition), links);
    const set = links.redactionSet;
    const title = `${this.text.sanitize(label, set)}: ${this.text.escape(check.name)}`;
    if (this.isFailed(check)) {
      return {
        color: slackFailedColor,
        title,
        text: this.details.render(check, set),
        fields,
        mrkdwn_in: ['text'],
      };
    }
    const isNotRun = check.status === MonitorCheckStatus.notRun;
    return { color: isNotRun ? slackNotRunColor : slackPassedColor, title, fields };
  }

  /**
   * The card's `Status` value, which the HTML run report shows too.
   *
   * @param check - the check's result.
   * @param transition - what changed for the check since the previous run; `undefined` when nothing did.
   * @returns `Passed`, `Failed`, `Skipped`, `Not run` or `Recovered (after <k> failed runs)`; `k` is the transition's, `0`
   *   when it has none.
   */
  describeStatus(check: IMonitorCheckResult, transition: ICheckTransition | undefined): string {
    if (check.status !== MonitorCheckStatus.passed) {
      return slackStatusLabels[check.status];
    }
    if (check.recovered || transition?.isRecovered === true) {
      return `Recovered (after ${transition?.failedRuns ?? 0} failed runs)`;
    }
    return slackStatusLabels.passed;
  }

  /**
   * The sentence the Slack text and the HTML report show for a check whose earlier scheduled fires the daemon skipped
   * (design §8.3).
   *
   * @param check - the check's result.
   * @returns `skipped <n> scheduled runs while the previous run was still going`, or `null` when it skipped none.
   */
  describeOverlap(check: IMonitorCheckResult): string | null {
    return check.overlapSkipped === 0
      ? null
      : `skipped ${check.overlapSkipped} scheduled runs while the previous run was still going`;
  }

  /** The eight fields, two to a row, in the layout's order. */
  private buildFields(
    check: IMonitorCheckResult,
    status: string,
    links: ISlackRunLinks,
  ): ISlackField[] {
    const counts = this.countSteps(check.steps);
    return [
      this.makeField(slackFieldTitles.status, status),
      this.makeField(slackFieldTitles.requests, String(counts.requestsExecuted)),
      this.makeField(
        slackFieldTitles.environment,
        this.text.sanitize(links.environmentName ?? slackNotAvailable, links.redactionSet),
      ),
      this.makeField(
        slackFieldTitles.assertions,
        `${counts.assertionsPassed} of ${counts.assertionsEvaluated}`,
      ),
      this.makeField(
        slackFieldTitles.runner,
        this.text.sanitize(links.runnerLabel, links.redactionSet),
      ),
      this.makeField(slackFieldTitles.scripts, `${counts.scriptsPassed} of ${counts.scriptsRun}`),
      this.makeField(slackFieldTitles.responseTime, String(counts.totalResponseMs)),
      this.makeField(
        slackFieldTitles.schemaChecks,
        `${counts.schemaChecksPassed} of ${counts.schemaChecksEvaluated}`,
      ),
    ];
  }

  /** A short field, so Slack lays two side by side. */
  private makeField(title: string, value: string): ISlackField {
    return { title, value, short: true };
  }

  /**
   * Adds up a check's last attempt. The run report has no request, script or schema counters, so each is derived: a
   * request is a step with a `request` that was not `notRun`; an assertion counts when it passed or failed (a
   * skipped one is neither); a schema check is an assertion described `matchesSchema`; scripts are the sums of each step's `scriptsRun` and `scriptsPassed`; the response time sums the
   * `timeMs` of every response. The HTML run report shows the same counts.
   *
   * @param steps - the steps of the check's last attempt.
   * @returns the card's counts.
   */
  countSteps(steps: readonly IMonitorStepResult[]): ICardCounts {
    const assertions = steps.flatMap((step) => step.assertions).filter(this.isEvaluated);
    const schemaChecks = assertions.filter(
      (assertion) => assertion.description === matchesSchemaDescription,
    );
    return {
      requestsExecuted: steps.filter(
        (step) => step.request !== null && step.status !== MonitorStepStatus.notRun,
      ).length,
      assertionsPassed: assertions.filter(this.isPassed).length,
      assertionsEvaluated: assertions.length,
      schemaChecksPassed: schemaChecks.filter(this.isPassed).length,
      schemaChecksEvaluated: schemaChecks.length,
      scriptsRun: steps.reduce((sum, step) => sum + step.scriptsRun, 0),
      scriptsPassed: steps.reduce((sum, step) => sum + step.scriptsPassed, 0),
      totalResponseMs: steps.reduce((sum, step) => sum + (step.response?.timeMs ?? 0), 0),
    };
  }

  /** Whether an assertion was evaluated: it held or it failed. */
  private readonly isEvaluated = (assertion: IMonitorAssertionResult): boolean =>
    assertion.status === MonitorStepStatus.passed || assertion.status === MonitorStepStatus.failed;

  /** Whether an assertion held. */
  private readonly isPassed = (assertion: IMonitorAssertionResult): boolean =>
    assertion.status === MonitorStepStatus.passed;
}
