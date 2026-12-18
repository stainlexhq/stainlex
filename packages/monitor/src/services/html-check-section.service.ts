import {
  htmlCheckStatusMarkClasses,
  htmlEmptyCell,
  htmlStepStatusMarks,
} from '../constants/html-run-report.constant.js';
import { matchesSchemaDescription } from '../constants/monitor-defaults.constant.js';
import { slackFieldTitles } from '../constants/slack-message.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorAssertionResult } from '../interfaces/i-monitor-assertion-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import { describeSkippedBlocks } from './condition-skip-text.function.js';
import { HtmlMarkupService } from './html-markup.service.js';
import { SlackCardService } from './slack-card.service.js';

/**
 * Renders one check of the HTML run report as the approved mockup lays it out (design §4.11): its heading and status,
 * its counts, and a card per step with the request, the response, every assertion's expected and actual value, the
 * extracted variable names, the scripts and the log.
 *
 * @remarks
 * A passed check's steps fold into a native `<details>`; a failed or skipped check's are open. Every value is redacted
 * against the run's set, then escaped, through {@link HtmlMarkupService}.
 */
export class HtmlCheckSectionService {
  constructor(
    private readonly cards: SlackCardService = new SlackCardService(),
    private readonly markup: HtmlMarkupService = new HtmlMarkupService(),
  ) {}

  /**
   * The id of a check's section, from its position: safe in an attribute whatever the check's name holds.
   *
   * @param position - the check's 1-based position in the report.
   * @returns `check-<position>`.
   */
  sectionId(position: number): string {
    return `check-${position}`;
  }

  /**
   * One check's section.
   *
   * @param check - the check's result.
   * @param transition - what changed for it, for the `Recovered (after <k> failed runs)` status.
   * @param position - its 1-based position in the report, for its id.
   * @param redactionSet - the run's secrets.
   * @returns the section's markup, ending in LF.
   */
  renderCheck(
    check: IMonitorCheckResult,
    transition: ICheckTransition | undefined,
    position: number,
    redactionSet: IRedactionSet,
  ): string {
    const id = this.sectionId(position);
    const state = this.cards.isFailed(check) ? 'failed' : 'passed';
    const status = this.markup.renderStatus(
      {
        text: this.cards.describeStatus(check, transition),
        markClass: htmlCheckStatusMarkClasses[check.status],
      },
      redactionSet,
    );
    return this.markup.joinLines([
      `<section class="check ${state}" id="${id}" aria-labelledby="${id}-title">`,
      `<h2 id="${id}-title">${this.markup.escape(check.name, redactionSet)} ${status}</h2>`,
      this.renderSummary(check, redactionSet),
      ...this.renderNotes(check, redactionSet),
      this.renderCounts(check, redactionSet),
      ...this.renderSteps(check, redactionSet),
      '</section>',
    ]);
  }

  /** The line under the heading: steps passed, the attempt, the duration and the check file. */
  private renderSummary(check: IMonitorCheckResult, redactionSet: IRedactionSet): string {
    const passed = check.steps.filter((step) => step.status === MonitorStepStatus.passed).length;
    return (
      `<p class="sub"><strong>${passed} of ${check.steps.length} steps passed</strong>, attempt ${check.attempts} ` +
      `of ${check.maxAttempts}, ${Math.round(check.durationMs)} ms. ` +
      `<code>${this.markup.escape(check.file, redactionSet)}</code></p>`
    );
  }

  /**
   * A passed retry's note, the skipped scheduled runs (design §8.3) and a line per condition block that did not hold
   * (M17 design 2 §8.3, as the Slack card and `monitor explain` print it); nothing when none applies.
   */
  private renderNotes(check: IMonitorCheckResult, redactionSet: IRedactionSet): string[] {
    const notes: string[] = [];
    if (check.status === MonitorCheckStatus.passed && check.attempts > 1) {
      notes.push(
        `<p class="retry">Passed on a retry. The steps below are attempt ${check.attempts}; a report keeps the ` +
          'last attempt only.</p>',
      );
    }
    const overlap = this.cards.describeOverlap(check);
    if (overlap !== null) {
      notes.push(
        `<p class="retry">${this.markup.escape(`This check ${overlap}.`, redactionSet)}</p>`,
      );
    }
    for (const line of describeSkippedBlocks(check.steps)) {
      notes.push(`<p class="retry">${this.markup.escape(line, redactionSet)}</p>`);
    }
    return notes;
  }

  /** The Slack card's counts, as one row of facts. */
  private renderCounts(check: IMonitorCheckResult, redactionSet: IRedactionSet): string {
    const counts = this.cards.countSteps(check.steps);
    const fact = (title: string, value: string): string =>
      this.markup.renderFact(title, value, redactionSet);
    const items = [
      fact(slackFieldTitles.requests, String(counts.requestsExecuted)),
      fact(
        slackFieldTitles.assertions,
        `${counts.assertionsPassed} of ${counts.assertionsEvaluated}`,
      ),
      fact(slackFieldTitles.scripts, `${counts.scriptsPassed} of ${counts.scriptsRun}`),
      fact(slackFieldTitles.responseTime, String(counts.totalResponseMs)),
      fact(
        slackFieldTitles.schemaChecks,
        `${counts.schemaChecksPassed} of ${counts.schemaChecksEvaluated}`,
      ),
    ];
    return `<dl class="counts">${items.join('')}</dl>`;
  }

  /** The step cards: open for a failed or skipped check, folded for a passed one; nothing when it has no step. */
  private renderSteps(check: IMonitorCheckResult, redactionSet: IRedactionSet): string[] {
    if (check.steps.length === 0) {
      return [];
    }
    const list = [
      '<ol class="steps">',
      ...check.steps.map((step) => this.renderStep(step, redactionSet)),
      '</ol>',
    ];
    if (this.cards.isFailed(check)) {
      return list;
    }
    const noun = check.steps.length === 1 ? 'step' : 'steps';
    return [
      `<details class="more"><summary>Show ${check.steps.length} ${noun}</summary>`,
      ...list,
      '</details>',
    ];
  }

  /** One step's card: its header, then its body when it has anything to show. */
  private renderStep(step: IMonitorStepResult, redactionSet: IRedactionSet): string {
    const body = this.renderStepBody(step, redactionSet);
    return [
      `<li class="step ${step.status}"><header><span class="ix">${step.index}</span>`,
      `<h3>${this.markup.escape(step.label, redactionSet)}</h3>`,
      this.markup.renderStatus(htmlStepStatusMarks[step.status], redactionSet),
      `<p class="req">${this.renderRequest(step, redactionSet)}</p></header>`,
      body.length === 0 ? '' : `<div class="body">${body.join('')}</div>`,
      '</li>',
    ].join('');
  }

  /** The method and URL the step sent, redacted; a plain note when it sent none. */
  private renderRequest(step: IMonitorStepResult, redactionSet: IRedactionSet): string {
    if (step.request === null) {
      return 'No request sent';
    }
    return `<b>${this.markup.escape(step.request.method, redactionSet)}</b> ${this.markup.escape(step.request.url, redactionSet)}`;
  }

  /**
   * The step's failure, response, assertions, extracted names, scripts, a failed step's excerpt and its log; empty
   * for a step that never ran.
   */
  private renderStepBody(step: IMonitorStepResult, redactionSet: IRedactionSet): string[] {
    const parts: string[] = [];
    if (step.failure !== null) {
      parts.push(
        `<p class="failure">${step.failure.kind}: ${this.markup.escape(step.failure.reason, redactionSet)}</p>`,
      );
    }
    if (step.response !== null) {
      const response = step.response;
      parts.push(
        `<dl class="resp">${this.markup.renderFact('Response', String(response.status), redactionSet)}` +
          `${this.markup.renderFact('Time', `${response.timeMs} ms`, redactionSet)}` +
          `${this.markup.renderFact('Size', `${response.sizeBytes} bytes`, redactionSet)}</dl>`,
      );
    }
    parts.push(...this.renderAssertions(step.assertions, redactionSet));
    parts.push(...this.renderExtras(step, redactionSet));
    return parts;
  }

  /** The assertions table, one row per assertion in the order written; nothing when the step has none. */
  private renderAssertions(
    assertions: readonly IMonitorAssertionResult[],
    redactionSet: IRedactionSet,
  ): string[] {
    if (assertions.length === 0) {
      return [];
    }
    return [
      '<table class="tbl asserts"><thead><tr><th scope="col">Result</th><th scope="col">Assertion</th>',
      '<th scope="col">Expected</th><th scope="col">Actual</th></tr></thead><tbody>',
      ...assertions.map((assertion) => this.renderAssertion(assertion, redactionSet)),
      '</tbody></table>',
    ];
  }

  /**
   * One assertion's row. A `matchesSchema` row shows its schema error alone as the actual value, with no expected
   * value (D-12, as `describeAssertionFailure` prints it).
   */
  private renderAssertion(assertion: IMonitorAssertionResult, redactionSet: IRedactionSet): string {
    const isSchema = assertion.description === matchesSchemaDescription;
    const isFailed = assertion.status === MonitorStepStatus.failed;
    const expected = isSchema
      ? htmlEmptyCell
      : `<code>${this.markup.escape(assertion.expected, redactionSet)}</code>`;
    const actualClass = isFailed ? ' class="actual-fail"' : '';
    return (
      `<tr><td data-label="">${this.markup.renderStatus(htmlStepStatusMarks[assertion.status], redactionSet)}</td>` +
      `<td data-label="Assertion"><code>${this.markup.escape(assertion.description, redactionSet)}</code></td>` +
      `<td data-label="Expected">${expected}</td>` +
      `<td data-label="Actual"${actualClass}><code>${this.markup.escape(assertion.actual, redactionSet)}</code></td></tr>`
    );
  }

  /**
   * A condition block's own step: how its `if` was decided, as `left is right` and whether it held, or that a
   * template in it had no value (M17 appendix §A.5); nothing on any other step.
   */
  private renderCondition(step: IMonitorStepResult, redactionSet: IRedactionSet): string[] {
    if (step.condition === undefined) {
      return [];
    }
    if (step.condition === null) {
      return [
        '<p class="extra"><span>Condition</span> not decided: a template in it had no value</p>',
      ];
    }
    const { left, is, right, isMet } = step.condition;
    const comparison = right === null ? `${left} ${is}` : `${left} ${is} ${right}`;
    const verdict = isMet ? 'held, so its steps ran' : 'did not hold, so its steps were skipped';
    return [
      `<p class="extra"><span>Condition</span> <code>${this.markup.escape(comparison, redactionSet)}</code> ${verdict}</p>`,
    ];
  }

  /** The extracted variable names, the scripts, a failed step's response excerpt and the log lines. */
  private renderExtras(step: IMonitorStepResult, redactionSet: IRedactionSet): string[] {
    const extras = this.renderCondition(step, redactionSet);
    if (step.extracted.length > 0) {
      const names = step.extracted.map(
        (name) => `<code>${this.markup.escape(name, redactionSet)}</code>`,
      );
      extras.push(`<p class="extra"><span>Extracted</span> ${names.join(', ')}</p>`);
    }
    if (step.scriptsRun > 0) {
      extras.push(
        `<p class="extra"><span>Scripts</span> ${step.scriptsPassed} of ${step.scriptsRun} passed</p>`,
      );
    }
    if (step.status === MonitorStepStatus.failed && step.response !== null) {
      extras.push(
        '<details class="more" open><summary>Response excerpt</summary>',
        `<pre>${this.markup.escape(step.response.excerpt, redactionSet)}</pre></details>`,
      );
    }
    if (step.logLines.length > 0) {
      extras.push(
        '<div class="extra"><span>Log</span>',
        `<pre>${this.markup.escape(step.logLines.join('\n'), redactionSet)}</pre></div>`,
      );
    }
    return extras;
  }
}
