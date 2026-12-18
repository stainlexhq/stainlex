import { maxSlackFailedAssertions } from '../constants/slack-message.constant.js';
import { matchesSchemaDescription } from '../constants/monitor-defaults.constant.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { IMonitorAssertionResult } from '../interfaces/i-monitor-assertion-result.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorStepResult } from '../interfaces/i-monitor-step-result.js';
import { describeSkippedBlocks } from './condition-skip-text.function.js';
import { SlackTextService } from './slack-text.service.js';

const codeFence = '```';

/**
 * Writes the text of a failed check's Slack card: where it failed, what did not hold and what came back (appendix
 * B.2, now the card's `text`).
 */
export class SlackFailureDetailService {
  constructor(private readonly text: SlackTextService = new SlackTextService()) {}

  /**
   * Renders the failure detail of one check.
   *
   * @remarks
   * The first failed step is the one that ended the attempt. A skipped check, or a failed one with no failed step
   * recorded, gets one line saying so. The response excerpt arrives already cut to 500 characters.
   *
   * @param check - the failed or skipped check.
   * @param set - the secrets to remove; every value from the check or the server is redacted, then escaped for Slack.
   * @returns LF-separated mrkdwn: the headline, one `•` line per failed assertion (at most 5) or the failure, the
   *   response line and the excerpt in a code block, then one `•` line per condition block that did not hold (M17).
   */
  render(check: IMonitorCheckResult, set: IRedactionSet): string {
    const name = this.text.escape(check.name);
    const step = check.steps.find((candidate) => candidate.status === MonitorStepStatus.failed);
    if (step === undefined) {
      const reason =
        check.status === MonitorCheckStatus.skipped ? 'was skipped' : 'failed before any step ran';
      return `*${name}* ${reason}`;
    }
    const label = this.text.sanitize(step.label, set);
    const headline = `*${name}* failed at step ${step.index} of ${check.steps.length}: ${label} (attempt ${check.attempts} of ${check.maxAttempts})`;
    const skippedBlocks = describeSkippedBlocks(check.steps).map((line) => `• ${line}`);
    return [headline, ...this.listEvidence(step, set), ...skippedBlocks].join('\n');
  }

  /** The bullet lines, the response line and the excerpt block of a failed step. */
  private listEvidence(step: IMonitorStepResult, set: IRedactionSet): string[] {
    const lines = step.assertions
      .filter((assertion) => assertion.status === MonitorStepStatus.failed)
      .slice(0, maxSlackFailedAssertions)
      .map((assertion) => this.describeAssertion(assertion, set));
    if (step.failure !== null) {
      lines.unshift(`• ${step.failure.kind}: ${this.text.sanitize(step.failure.reason, set)}`);
    }
    if (step.response !== null) {
      lines.push(`• Response: ${step.response.status} in ${step.response.timeMs} ms`);
      if (step.response.excerpt !== '') {
        lines.push(codeFence, this.text.sanitize(step.response.excerpt, set), codeFence);
      }
    }
    return lines;
  }

  /** One failed assertion: `matchesSchema` names its first error; any other shows expected and actual. */
  private describeAssertion(assertion: IMonitorAssertionResult, set: IRedactionSet): string {
    const clean = (text: string): string => this.text.sanitize(text, set);
    if (assertion.description === matchesSchemaDescription) {
      return `• \`${clean(assertion.description)}\`: ${clean(assertion.actual)}`;
    }
    return `• \`${clean(assertion.description)}\`: expected \`${clean(assertion.expected)}\`, got \`${clean(assertion.actual)}\``;
  }
}
