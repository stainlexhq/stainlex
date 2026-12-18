import { htmlEntities } from '../constants/html-markup.constant.js';
import { maxSlackFailedAssertions } from '../constants/slack-message.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import { describeAssertionFailure } from './assertion-failure-text.function.js';

/** The pattern of every character {@link htmlEntities} replaces; XML 1.0 predefines the same five entities. */
const xmlSpecialCharacters = /[&<>"']/g;

/** The XML declaration: UTF-8, as appendix C.3 requires. */
const xmlDeclaration = '<?xml version="1.0" encoding="UTF-8"?>';

/**
 * Whether XML 1.0 allows the code point in a document: tab, LF, CR and everything from space up, bar the surrogate
 * range, U+FFFE and U+FFFF.
 */
function isXmlCharacter(codePoint: number): boolean {
  return (
    codePoint === 0x9 ||
    codePoint === 0xa ||
    codePoint === 0xd ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    codePoint >= 0x10000
  );
}

/**
 * Renders a `monitor run` report as JUnit XML for CI test reporters (F48, appendix C.3): one `<testsuite>` per check,
 * one `<testcase>` per step.
 *
 * @remarks
 * A pure formatter. The report's strings are already redacted when they enter it (`RunReportService.redact`), so
 * this only escapes: redacting again would not change the text, and escaping twice would corrupt it. Deterministic:
 * the same report gives the same bytes (UTF-8, LF, times in seconds with three decimals).
 */
export class JunitReportService {
  /**
   * Renders the report.
   *
   * @param report - the run report, already redacted.
   * @returns the XML document, ending in one LF.
   */
  toJunit(report: IMonitorRunReport): string {
    const tests = report.checks.reduce((sum, check) => sum + this.countCases(check), 0);
    const failures = report.checks.reduce((sum, check) => sum + this.countFailures(check), 0);
    const attributes = this.renderAttributes([
      ['name', report.label],
      ['tests', String(tests)],
      ['failures', String(failures)],
      ['time', this.toSeconds(report.checks.reduce((sum, check) => sum + check.durationMs, 0))],
    ]);
    return [
      xmlDeclaration,
      `<testsuites ${attributes}>`,
      ...report.checks.flatMap((check) => this.renderSuite(check)),
      '</testsuites>',
      '',
    ].join('\n');
  }

  /** One `<testsuite>` with its `<testcase>` lines, indented two spaces. */
  private renderSuite(check: IMonitorCheckResult): string[] {
    const attributes = this.renderAttributes([
      ['name', check.name],
      ['tests', String(this.countCases(check))],
      ['failures', String(this.countFailures(check))],
      ['skipped', String(this.countSkips(check))],
      ['time', this.toSeconds(check.durationMs)],
    ]);
    return [
      `  <testsuite ${attributes}>`,
      ...check.steps.flatMap((step) => this.renderCase(check, step)),
      ...this.renderCheckCase(check),
      '  </testsuite>',
    ];
  }

  /**
   * The one synthetic `<testcase>` of a check that did not pass yet has no failed or skipped step to show it (skipped
   * for a missing variable, failed before any step ran), so a CI reporter never shows it green.
   */
  private renderCheckCase(check: IMonitorCheckResult): string[] {
    if (!this.needsCheckCase(check)) {
      return [];
    }
    const attributes = this.renderAttributes([
      ['name', `${check.name}: check`],
      ['classname', check.name],
      ['time', this.toSeconds(0)],
    ]);
    if (check.status === MonitorCheckStatus.skipped) {
      return [`    <testcase ${attributes}>`, '      <skipped/>', '    </testcase>'];
    }
    const message = this.escape(`check ${check.status} outside any step`);
    return [
      `    <testcase ${attributes}>`,
      `      <failure message="${message}" type="check">${message}</failure>`,
      '    </testcase>',
    ];
  }

  /** Whether the check did not pass and none of its steps is failed or skipped. */
  private needsCheckCase(check: IMonitorCheckResult): boolean {
    return (
      check.status !== MonitorCheckStatus.passed &&
      !check.steps.some((step) => step.status === MonitorStepStatus.failed || this.isSkipped(step))
    );
  }

  /** The check's step cases plus its synthetic case, if any. */
  private countCases(check: IMonitorCheckResult): number {
    return check.steps.length + Number(this.needsCheckCase(check));
  }

  /** The check's failed steps plus its synthetic failure, if any. */
  private countFailures(check: IMonitorCheckResult): number {
    const synthetic = this.needsCheckCase(check) && check.status === MonitorCheckStatus.failed;
    return this.countFailed(check.steps) + Number(synthetic);
  }

  /** The check's skipped steps plus its synthetic skip, if any. */
  private countSkips(check: IMonitorCheckResult): number {
    const synthetic = this.needsCheckCase(check) && check.status === MonitorCheckStatus.skipped;
    return this.countSkipped(check.steps) + Number(synthetic);
  }

  /** One `<testcase>`: self-closing when it passed, holding `<skipped/>` or `<failure>` otherwise. */
  private renderCase(check: IMonitorCheckResult, step: IMonitorStepResult): string[] {
    const attributes = this.renderAttributes([
      ['name', `${step.index}. ${step.label}`],
      ['classname', check.name],
      ['time', this.toSeconds(step.response?.timeMs ?? 0)],
    ]);
    if (this.isSkipped(step)) {
      return [`    <testcase ${attributes}>`, '      <skipped/>', '    </testcase>'];
    }
    if (step.status !== MonitorStepStatus.failed) {
      return [`    <testcase ${attributes}/>`];
    }
    return [`    <testcase ${attributes}>`, this.renderFailure(step), '    </testcase>'];
  }

  /** The `<failure>` line: the first line as `message`, the type from the failure kind, every line as text. */
  private renderFailure(step: IMonitorStepResult): string {
    const lines = this.listFailureLines(step);
    const attributes = this.renderAttributes([
      ['message', (lines[0] ?? '').split(/\r?\n/)[0] ?? ''],
      ['type', step.failure?.kind ?? 'assertion'],
    ]);
    return `      <failure ${attributes}>${this.escape(lines.join('\n'))}</failure>`;
  }

  /**
   * Appendix B.2's lines for a failed step, in plain text: one per failed assertion (at most 5) or the failure line,
   * then the response line and its excerpt.
   */
  private listFailureLines(step: IMonitorStepResult): string[] {
    const lines = step.assertions
      .filter((assertion) => assertion.status === MonitorStepStatus.failed)
      .slice(0, maxSlackFailedAssertions)
      .map((assertion) => describeAssertionFailure(assertion));
    if (step.failure !== null) {
      lines.unshift(`${step.failure.kind}: ${step.failure.reason}`);
    }
    if (step.response !== null) {
      lines.push(`Response: ${step.response.status} in ${step.response.timeMs} ms`);
      if (step.response.excerpt !== '') {
        lines.push(step.response.excerpt);
      }
    }
    return lines;
  }

  /** Whether the step did not run to a verdict: `skipped`, or `notRun` after an earlier failure. */
  private isSkipped(step: IMonitorStepResult): boolean {
    return step.status === MonitorStepStatus.skipped || step.status === MonitorStepStatus.notRun;
  }

  private countFailed(steps: readonly IMonitorStepResult[]): number {
    return steps.filter((step) => step.status === MonitorStepStatus.failed).length;
  }

  private countSkipped(steps: readonly IMonitorStepResult[]): number {
    return steps.filter((step) => this.isSkipped(step)).length;
  }

  /** Milliseconds as seconds with three decimals, as JUnit reporters expect. */
  private toSeconds(milliseconds: number): string {
    return (milliseconds / 1000).toFixed(3);
  }

  /** `name="value"` pairs separated by a space, each value escaped. */
  private renderAttributes(pairs: ReadonlyArray<readonly [string, string]>): string {
    return pairs.map(([name, value]) => `${name}="${this.escape(value)}"`).join(' ');
  }

  /** Drops the characters XML 1.0 forbids, then escapes `& < > " '`. */
  private escape(text: string): string {
    const legal = [...text].filter((character) => isXmlCharacter(character.codePointAt(0) ?? 0));
    return legal
      .join('')
      .replace(xmlSpecialCharacters, (character) => htmlEntities.get(character) ?? character);
  }
}
