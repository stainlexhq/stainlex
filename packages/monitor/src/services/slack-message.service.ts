import {
  checkFileInvalidCode,
  maxSlackCards,
  maxSlackInvalidFiles,
  slackFailedColor,
  slackLinkSeparator,
  slackLinkTexts,
  slackNotAvailable,
  slackPassedColor,
  slackTopLine,
} from '../constants/slack-message.constant.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { ICheckTransition } from '../interfaces/i-check-transition.js';
import type { IMonitorCheckResult } from '../interfaces/i-monitor-check-result.js';
import type { IMonitorRunReport } from '../interfaces/i-monitor-run-report.js';
import type { ISlackAttachment } from '../interfaces/i-slack-attachment.js';
import type { ISlackMessage } from '../interfaces/i-slack-message.js';
import type { ISlackRoute } from '../interfaces/i-slack-route.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';
import type { ISlackWebhookBody } from '../interfaces/i-slack-webhook-body.js';
import { countNotRun, describeRunVerdict } from './run-verdict.function.js';
import { SlackTextService } from './slack-text.service.js';
import { SlackCardService } from './slack-card.service.js';

const millisecondsPerMinute = 60_000;
const intervalUnitMs: Readonly<Record<string, number>> = {
  d: 86_400_000,
  h: 3_600_000,
  m: millisecondsPerMinute,
  s: 1000,
};

/**
 * Renders a monitor run as Slack messages: one webhook body per route that has a check to report, a top line and one
 * legacy attachment per check (design §6, appendix §B as amended by the 2026-12-11 card layout).
 *
 * @remarks
 * Pure and deterministic: times are UTC text from the report and transitions, never the host's locale. The redaction
 * set is applied to the whole serialized body, last; the webhook URL is never in it, only its `{{env.NAME}}`.
 */
export class SlackMessageService {
  constructor(
    private readonly cards: SlackCardService = new SlackCardService(),
    private readonly text: SlackTextService = new SlackTextService(),
  ) {}

  /**
   * Renders the run's messages.
   *
   * @remarks
   * A check contributes to its route when its `notify` is `every-run`, it failed or was skipped, it recovered, it
   * missed runs or the daemon skipped some of its scheduled runs. A route with no contributing check gets no message.
   *
   * @param report - the run report.
   * @param transitions - what changed for each check since the previous run.
   * @param routes - the webhooks and the checks that post to each.
   * @param links - the run's links, runner and redaction set, from the caller.
   * @returns one message per route with a contributing check, in route order.
   */
  render(
    report: IMonitorRunReport,
    transitions: readonly ICheckTransition[],
    routes: readonly ISlackRoute[],
    links: ISlackRunLinks,
  ): ISlackMessage[] {
    const transitionByName = new Map(
      transitions.map((transition) => [transition.checkName, transition]),
    );
    return routes.flatMap((route) => {
      const contributing = this.pickContributing(report, route, transitionByName);
      if (contributing.length === 0) {
        return [];
      }
      const body = this.buildBody(report, contributing, transitionByName, links);
      return [{ webhookReference: route.webhookReference, body }];
    });
  }

  /**
   * The route's checks that call for a message, failed first, then by name; `render` gives the route a message
   * exactly when this is not empty.
   *
   * @param report - the run report.
   * @param route - the webhook and its checks.
   * @param transitionByName - what changed for each check, by name.
   * @returns the contributing checks' results.
   */
  pickContributing(
    report: IMonitorRunReport,
    route: ISlackRoute,
    transitionByName: ReadonlyMap<string, ICheckTransition>,
  ): IMonitorCheckResult[] {
    const contributing = route.checkNames.flatMap((name, index) => {
      const check = report.checks.find((candidate) => candidate.name === name);
      const isEveryRun = route.notifyModes[index] === MonitorNotifyMode.everyRun;
      return check !== undefined &&
        (isEveryRun || this.isCalledFor(check, transitionByName.get(name)))
        ? [check]
        : [];
    });
    return contributing.sort((left, right) => this.compareChecks(left, right));
  }

  /**
   * Whether a check reports whatever its `notify`: it failed or was skipped, recovered, missed runs, or skipped
   * scheduled runs while its previous run was still going.
   */
  private isCalledFor(
    check: IMonitorCheckResult,
    transition: ICheckTransition | undefined,
  ): boolean {
    return (
      this.cards.isFailed(check) ||
      transition?.isRecovered === true ||
      (transition?.missedRuns ?? 0) > 0 ||
      check.overlapSkipped > 0
    );
  }

  /** Failed checks before the rest, each group in name order. */
  private compareChecks(left: IMonitorCheckResult, right: IMonitorCheckResult): number {
    const leftFailed = this.cards.isFailed(left);
    if (leftFailed !== this.cards.isFailed(right)) {
      return leftFailed ? -1 : 1;
    }
    return this.compareNames(left.name, right.name);
  }

  /** The top text and the cards, the cards cut to five with a closing line for the rest. */
  private buildBody(
    report: IMonitorRunReport,
    contributing: readonly IMonitorCheckResult[],
    transitionByName: ReadonlyMap<string, ICheckTransition>,
    links: ISlackRunLinks,
  ): ISlackWebhookBody {
    const shown = contributing.slice(0, maxSlackCards);
    const hidden = contributing.slice(maxSlackCards);
    const attachments: ISlackAttachment[] = shown.map((check) =>
      this.cards.buildCard(check, transitionByName.get(check.name), report.label, links),
    );
    if (hidden.length > 0) {
      attachments.push({
        color: hidden.some((check) => this.cards.isFailed(check))
          ? slackFailedColor
          : slackPassedColor,
        text: `…and ${hidden.length} more`,
      });
    }
    const lines = [
      `${this.describeRun(report)}${this.buildTopLineLinks(shown[0], links)}`,
      ...shown.flatMap((check) => this.buildMissedRunLine(transitionByName.get(check.name))),
      ...shown.flatMap((check) => this.buildOverlapLine(check)),
      ...this.buildInvalidFileLines(report, links),
    ];
    return { text: lines.join('\n'), attachments };
  }

  /**
   * `Monitor run completed.`; for a run whose deadline cut checks off, its verdict and how many:
   * `Monitor run incomplete. <k> of <n> checks not run.`
   */
  private describeRun(report: IMonitorRunReport): string {
    const notRun = countNotRun(report);
    return notRun === 0
      ? slackTopLine
      : `Monitor ${describeRunVerdict(report).toLowerCase()}. ${notRun} of ${report.checks.length} checks not run.`;
  }

  /** The top line's links, or the saved report's path when the run has no URL. */
  private buildTopLineLinks(
    firstCheck: IMonitorCheckResult | undefined,
    links: ISlackRunLinks,
  ): string {
    const parts: string[] = [];
    if (links.viewRunUrl !== null) {
      parts.push(
        `<${this.text.redactOnly(links.viewRunUrl, links.redactionSet)}|${slackLinkTexts.viewRun}>`,
      );
    }
    const repositoryPath =
      firstCheck === undefined ? undefined : links.editCheckPaths.get(firstCheck.file);
    if (links.editCheckBaseUrl !== null && repositoryPath !== undefined) {
      const base = links.editCheckBaseUrl.replace(/\/+$/, '');
      const url = this.text.redactOnly(`${base}/${repositoryPath}`, links.redactionSet);
      parts.push(`<${url}|${slackLinkTexts.editCheck}>`);
    }
    const reportNote =
      links.viewRunUrl === null && links.reportPath !== null
        ? ` Full report saved at ${this.text.sanitize(links.reportPath, links.redactionSet)}.`
        : '';
    const joined = parts.join(slackLinkSeparator);
    return `${reportNote}${joined === '' ? '' : ` ${joined}`}`;
  }

  /** Appendix B.4: `⚠️ Missed runs: *<check>* last ran <time>, <m> min ago; about <c> runs missed (every <d>)`. */
  private buildMissedRunLine(transition: ICheckTransition | undefined): string[] {
    if (transition === undefined || transition.missedRuns === 0 || transition.lastRunAt === null) {
      return [];
    }
    const minutesAgo = Math.floor((transition.gapMs ?? 0) / millisecondsPerMinute);
    const every =
      transition.intervalMs === null
        ? slackNotAvailable
        : this.formatInterval(transition.intervalMs);
    return [
      `⚠️ Missed runs: *${this.text.escape(transition.checkName)}* last ran ${this.formatUtc(transition.lastRunAt)}, ${minutesAgo} min ago; about ${transition.missedRuns} runs missed (every ${every})`,
    ];
  }

  /** `⚠️ *<check>* skipped <n> scheduled runs while the previous run was still going` (design §8.3). */
  private buildOverlapLine(check: IMonitorCheckResult): string[] {
    const overlap = this.cards.describeOverlap(check);
    return overlap === null ? [] : [`⚠️ *${this.text.escape(check.name)}* ${overlap}`];
  }

  /** Appendix B.5: `⚠️ <k> check file(s) not run: <path> (<code>)`, one per file, at most five; `k` is the total. */
  private buildInvalidFileLines(report: IMonitorRunReport, links: ISlackRunLinks): string[] {
    const invalid = report.diagnostics.filter(
      (diagnostic) => diagnostic.code === checkFileInvalidCode,
    );
    return invalid
      .slice(0, maxSlackInvalidFiles)
      .map(
        (diagnostic) =>
          `⚠️ ${invalid.length} check file(s) not run: ${this.text.sanitize(diagnostic.location.config?.file ?? diagnostic.message, links.redactionSet)} (${diagnostic.code})`,
      );
  }

  /** `YYYY-MM-DD HH:MM UTC` from the instant, never the host locale. */
  private formatUtc(instant: Date): string {
    return `${instant.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  }

  /** The interval in its largest whole unit: `5m`, `2h`, `1d`; milliseconds that are not whole seconds stay `<n>ms`. */
  private formatInterval(intervalMs: number): string {
    const unit = Object.entries(intervalUnitMs).find(([, size]) => intervalMs % size === 0);
    return unit === undefined ? `${intervalMs}ms` : `${intervalMs / unit[1]}${unit[0]}`;
  }

  /** Code-unit order, so the sort never depends on the host's locale. */
  private compareNames(left: string, right: string): number {
    if (left === right) {
      return 0;
    }
    return left < right ? -1 : 1;
  }
}
