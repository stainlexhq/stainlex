import { defaultMonitorLocation } from '../constants/monitor-defaults.constant.js';
import {
  ciFlagOn,
  githubRunVariables,
  gitlabRunVariables,
  hostLabelVariables,
  runnerLabels,
} from '../constants/monitor-run-links.constant.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorRunRequest } from '../interfaces/i-monitor-run-request.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import type { ISlackRoute } from '../interfaces/i-slack-route.js';
import type { ISlackRunLinks } from '../interfaces/i-slack-run-links.js';

/** A path that starts at a root: `/`, `\`, or a drive such as `C:`. */
const absolutePattern = /^(?:[/\\]|[A-Za-z]:)/u;

/**
 * Builds what `SlackMessageService.render` and the HTML run report read besides the run report: the Slack routes
 * and the run's links (F48, design §6, appendix 2 §J.5, the 2026-12-11 card layout and "View full run" notes).
 *
 * @remarks
 * Pure: every CI fact comes from the environment core passes in, never from `process.env`, and paths are only split on
 * `/`, so no Node built-in is needed.
 */
export class SlackRunContextService {
  /**
   * Groups the checks that post to Slack by webhook (appendix 2 §J.5).
   *
   * @param checks - the run's selected checks.
   * @returns one route per distinct `slack.webhook`, sorted by reference; each lists its checks by name, with their
   *   `notify` (default `failures`).
   */
  buildRoutes(checks: readonly ILoadedCheck[]): ISlackRoute[] {
    const byWebhook = new Map<string, ILoadedCheck[]>();
    for (const check of checks) {
      const webhook = check.file.slack?.webhook;
      if (webhook !== undefined) {
        byWebhook.set(webhook, [...(byWebhook.get(webhook) ?? []), check]);
      }
    }
    return [...byWebhook.keys()].sort(this.compareText).map((webhookReference) => {
      const routed = [...(byWebhook.get(webhookReference) ?? [])].sort((left, right) =>
        this.compareText(left.file.name, right.file.name),
      );
      return {
        webhookReference,
        checkNames: routed.map((check) => check.file.name),
        notifyModes: routed.map((check) => check.file.notify ?? MonitorNotifyMode.failures),
      };
    });
  }

  /**
   * Resolves the run's links, runner and environment from the environment map.
   *
   * @param request - the run's request: its environment map, `--environment`, report path and start directory.
   * @param checks - the run's selected checks, whose own environment names the run's when they share one.
   * @param redactionSet - the run's secrets, removed from every value the message or report shows.
   * @returns `viewRunUrl` from GitHub's `<server>/<repo>/actions/runs/<id>` or GitLab's `<job>/artifacts/browse`,
   *   else `null`, and `null` under `--no-report-file` (no artifact to show); `editCheckBaseUrl` from the commit's
   *   tree on the same host, else `null`; each check's repository path; the report path; the runner label, the
   *   request's when set, else detected from the environment; and `--environment`, else the one environment every selected check names, else `null`.
   */
  resolveLinks(
    request: IMonitorRunRequest,
    checks: readonly ILoadedCheck[],
    redactionSet: IRedactionSet,
  ): ISlackRunLinks {
    const environment = request.environment;
    const read = (name: string): string => environment[name] ?? '';
    const githubRepositoryUrl = this.joinIfAll([
      read(githubRunVariables.serverUrl),
      read(githubRunVariables.repository),
    ]);
    const gitlabJobUrl = read(gitlabRunVariables.jobUrl);
    const githubRunUrl = this.joinIfAll([
      githubRepositoryUrl ?? '',
      'actions/runs',
      read(githubRunVariables.runId),
    ]);
    const ciRunUrl =
      githubRunUrl ?? (gitlabJobUrl === '' ? null : `${gitlabJobUrl}/artifacts/browse`);
    return {
      viewRunUrl: request.reportPath === null ? null : ciRunUrl,
      editCheckBaseUrl:
        this.joinIfAll([githubRepositoryUrl ?? '', 'blob', read(githubRunVariables.commitSha)]) ??
        this.joinIfAll([
          read(gitlabRunVariables.projectUrl),
          '-/blob',
          read(gitlabRunVariables.commitSha),
        ]),
      editCheckPaths: this.resolveRepositoryPaths(request, checks),
      reportPath: request.reportPath,
      runnerLabel: this.appendLocation(this.resolveRunnerLabel(request), request.location),
      environmentName: request.environmentName ?? this.resolveSharedEnvironment(checks),
      redactionSet,
    };
  }

  /**
   * Each check's path from `request.repositoryRoot`, by `/`-separated segments. A relative check path is read from
   * the start directory. A check outside the root gets no entry.
   */
  private resolveRepositoryPaths(
    request: IMonitorRunRequest,
    checks: readonly ILoadedCheck[],
  ): Map<string, string> {
    const startDirectory = request.buildSource.startDirectory;
    const root = this.splitSegments(request.repositoryRoot);
    return new Map(
      checks.flatMap((check): Array<[string, string]> => {
        const normalized = check.path.replaceAll('\\', '/');
        const full = this.splitSegments(
          absolutePattern.test(normalized) ? normalized : `${startDirectory}/${normalized}`,
        );
        const isInside = full.length > root.length && root.every((part, at) => full[at] === part);
        return isInside ? [[check.path, full.slice(root.length).join('/')]] : [];
      }),
    );
  }

  /**
   * The segments of a path, `\` read as `/`, with `.` and `..` folded away. An absolute path leads with its root
   * segment (`""` or `C:`), which `..` never removes; a relative path keeps a `..` that climbs above its start, so it
   * never matches a root.
   */
  private splitSegments(path: string): string[] {
    const isAbsolute = absolutePattern.test(path);
    const segments: string[] = [];
    for (const part of path.replaceAll('\\', '/').split('/')) {
      if (part === '..') {
        this.climb(segments, isAbsolute);
      } else if (part !== '.' && (part !== '' || segments.length === 0)) {
        segments.push(part);
      }
    }
    return segments;
  }

  /** One `..`: drops the last segment, but never an absolute path's root; a relative path past its start keeps it. */
  private climb(segments: string[], isAbsolute: boolean): void {
    if (segments.length > (isAbsolute ? 1 : 0) && segments.at(-1) !== '..') {
      segments.pop();
    } else if (!isAbsolute) {
      segments.push('..');
    }
  }

  /**
   * The request's `runnerLabel` when set (a serverless runner's), else `GitHub Actions`, `GitLab CI`, else the host's
   * name from the environment, else `local`.
   */
  private resolveRunnerLabel(request: IMonitorRunRequest): string {
    if (request.runnerLabel !== null) {
      return request.runnerLabel;
    }
    const environment = request.environment;
    if (environment[githubRunVariables.isActions] === ciFlagOn) {
      return runnerLabels.github;
    }
    if (environment[gitlabRunVariables.isCi] === ciFlagOn) {
      return runnerLabels.gitlab;
    }
    const hostVariable = hostLabelVariables.find((name) => (environment[name] ?? '') !== '');
    return hostVariable === undefined
      ? runnerLabels.unknownHost
      : (environment[hostVariable] ?? '');
  }

  /** The runner's label, with the location after it unless it is `default`, so a one-location card is unchanged. */
  private appendLocation(runnerLabel: string, location: string): string {
    return location === defaultMonitorLocation ? runnerLabel : `${runnerLabel} (${location})`;
  }

  /** The environment every check names, when they all name the same one; else `null`. */
  private resolveSharedEnvironment(checks: readonly ILoadedCheck[]): string | null {
    const names = new Set(checks.map((check) => check.file.environment ?? null));
    const [only] = names;
    return names.size === 1 ? (only ?? null) : null;
  }

  /** The parts joined by `/`, or `null` when any part is empty. */
  private joinIfAll(parts: readonly string[]): string | null {
    return parts.every((part) => part !== '') ? parts.join('/') : null;
  }

  /** Code-unit order, so the routes never depend on the host's locale. */
  private readonly compareText = (left: string, right: string): number => {
    if (left === right) {
      return 0;
    }
    return left < right ? -1 : 1;
  };
}
