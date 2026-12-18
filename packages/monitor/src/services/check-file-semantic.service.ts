import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IParsedYaml } from '@stainlex/source-positions';

import { maxCheckSteps } from '../constants/monitor-defaults.constant.js';
import { envReferencePattern } from '../constants/monitor-literal.constant.js';
import { JsonPathUnsupportedException } from '../exceptions/json-path-unsupported.exception.js';
import type { IJsonPathSite } from '../interfaces/i-json-path-site.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { ISettingsSecretSite } from '../interfaces/i-settings-secret-site.js';
import type { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import type { JsonPathService } from './json-path.service.js';
import type { ScheduleService } from './schedule.service.js';

/**
 * Checks what the JSON schema cannot: the cron expression, every JSONPath and each `alerts:` name of a check file, and
 * the secret-bearing values of `monitors/config.yml`.
 */
export class CheckFileSemanticService {
  /**
   * @param diagnosticService - locates and builds the diagnostics.
   * @param jsonPathService - parses the paths.
   * @param scheduleService - validates the cron expression.
   */
  constructor(
    private readonly diagnosticService: CheckFileDiagnosticService,
    private readonly jsonPathService: JsonPathService,
    private readonly scheduleService: ScheduleService,
  ) {}

  /**
   * Checks a schema-valid check file.
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @param file - the validated document.
   * @param channelNames - the channels `monitors/config.yml` declares; empty without the file; `null` when the
   *   file has an Error, which skips the `alerts:` check.
   * @returns `Monitor/ScheduleInvalid` for a cron that is not five numeric fields or never fires,
   *   `Monitor/JsonPathUnsupported` for an assertion or extraction path outside the subset (a condition block's steps
   *   included), `Monitor/CheckFileInvalid` for more than 100 steps counting the blocks' steps (M17), and
   *   `Monitor/AlertChannelUnknown` for each `alerts:` name not in `channelNames` (none when it is `null`); all are
   *   Errors.
   */
  inspect(
    path: string,
    positions: IParsedYaml,
    file: IMonitorCheckFile,
    channelNames: ReadonlySet<string> | null,
  ): IDiagnostic[] {
    return [
      ...this.inspectCron(path, positions, file),
      ...this.inspectStepCount(path, positions, file),
      ...this.listJsonPathSites(file).flatMap((site) =>
        this.inspectJsonPath(path, positions, site),
      ),
      ...this.inspectAlerts(path, positions, file, channelNames),
    ];
  }

  /**
   * Checks a schema-valid `monitors/config.yml` (M17 appendix §B).
   *
   * @param path - the file's path.
   * @param positions - the parsed file.
   * @param settings - the validated document.
   * @returns a `Monitor/LiteralSecret` Error for each secret-bearing value (a channel's `webhook`, `smtp`,
   *   `routingKey`, `url` or `secret`, and the heartbeat URLs) that is not exactly `{{env.NAME}}`. The message names
   *   the place, never the value.
   */
  inspectSettings(
    path: string,
    positions: IParsedYaml,
    settings: IMonitorSettingsFile,
  ): IDiagnostic[] {
    return this.listSecretSites(settings)
      .filter(({ value }) => value !== undefined && !envReferencePattern.test(value))
      .map(({ segments }) => {
        const location = this.diagnosticService.locate(path, positions, segments);
        return this.diagnosticService.build(
          'Monitor/LiteralSecret',
          DiagnosticSeverity.error,
          `${location.keyPath} is not exactly {{env.NAME}}, so the file would hold a secret. Move the value to an environment variable and write {{env.NAME}}.`,
          location,
        );
      });
  }

  /** Every secret-bearing value of the settings file, channels in file order, then the heartbeat. */
  private listSecretSites(settings: IMonitorSettingsFile): ISettingsSecretSite[] {
    const channelSites = Object.entries(settings.channels ?? {}).flatMap(([name, channel]) => {
      const at = (kind: string, key: string, value: string | undefined): ISettingsSecretSite => ({
        value,
        segments: ['channels', name, kind, key],
      });
      return [
        at('slack', 'webhook', channel.slack?.webhook),
        at('email', 'smtp', channel.email?.smtp),
        at('pagerduty', 'routingKey', channel.pagerduty?.routingKey),
        at('webhook', 'url', channel.webhook?.url),
        at('webhook', 'secret', channel.webhook?.secret),
      ];
    });
    return [
      ...channelSites,
      { value: settings.heartbeat?.url, segments: ['heartbeat', 'url'] },
      { value: settings.heartbeat?.failUrl, segments: ['heartbeat', 'failUrl'] },
    ];
  }

  private inspectAlerts(
    path: string,
    positions: IParsedYaml,
    file: IMonitorCheckFile,
    channelNames: ReadonlySet<string> | null,
  ): IDiagnostic[] {
    if (channelNames === null) {
      return [];
    }
    return (file.alerts ?? []).flatMap((name, index) =>
      channelNames.has(name)
        ? []
        : [
            this.diagnosticService.build(
              'Monitor/AlertChannelUnknown',
              DiagnosticSeverity.error,
              `alerts names the channel "${name}", which monitors/config.yml does not declare. Add the channel under channels in config.yml, or fix the name.`,
              this.diagnosticService.locate(path, positions, ['alerts', String(index)]),
            ),
          ],
    );
  }

  /** Every `path` of an assertion and of an extraction, in file order, a condition block's steps included. */
  private listJsonPathSites(file: IMonitorCheckFile): IJsonPathSite[] {
    return file.steps.flatMap((step, stepIndex) =>
      this.listStepJsonPathSites(step, ['steps', String(stepIndex)]),
    );
  }

  /** The JSONPath sites of one step at the given segments, then those of its block's steps. */
  private listStepJsonPathSites(step: IMonitorStepConfig, at: readonly string[]): IJsonPathSite[] {
    return [
      ...(step.assert ?? []).map((assertion, index) => ({
        jsonPath: assertion.path,
        segments: [...at, 'assert', String(index), 'path'],
      })),
      ...(step.extract ?? []).map((extraction, index) => ({
        jsonPath: extraction.path,
        segments: [...at, 'extract', String(index), 'path'],
      })),
      ...(step.steps ?? []).flatMap((inner, index) =>
        this.listStepJsonPathSites(inner, [...at, 'steps', String(index)]),
      ),
    ];
  }

  /**
   * The check's 100-step limit counts a condition block's steps beside the block's own (M17 design 2 §8.3), which the
   * schema cannot add up.
   */
  private inspectStepCount(
    path: string,
    positions: IParsedYaml,
    file: IMonitorCheckFile,
  ): IDiagnostic[] {
    const count = file.steps.reduce((total, step) => total + 1 + (step.steps?.length ?? 0), 0);
    if (count <= maxCheckSteps) {
      return [];
    }
    return [
      this.diagnosticService.build(
        'Monitor/CheckFileInvalid',
        DiagnosticSeverity.error,
        `${path}: the check has ${count} steps counting the steps inside its if blocks; a check holds at most ${maxCheckSteps}.`,
        this.diagnosticService.locate(path, positions, ['steps']),
      ),
    ];
  }

  private inspectCron(
    path: string,
    positions: IParsedYaml,
    file: IMonitorCheckFile,
  ): IDiagnostic[] {
    const cron = file.schedule?.cron;
    const problem = cron === undefined ? null : this.scheduleService.validateCron(cron);
    if (problem === null) {
      return [];
    }
    return [
      this.diagnosticService.build(
        'Monitor/ScheduleInvalid',
        DiagnosticSeverity.error,
        problem,
        this.diagnosticService.locate(path, positions, ['schedule', 'cron']),
      ),
    ];
  }

  private inspectJsonPath(
    path: string,
    positions: IParsedYaml,
    { jsonPath, segments }: IJsonPathSite,
  ): IDiagnostic[] {
    if (jsonPath === undefined) {
      return [];
    }
    try {
      this.jsonPathService.parse(jsonPath);
      return [];
    } catch (error) {
      if (!(error instanceof JsonPathUnsupportedException)) {
        throw error;
      }
      return [
        this.diagnosticService.build(
          error.code,
          DiagnosticSeverity.error,
          error.message,
          this.diagnosticService.locate(path, positions, segments),
        ),
      ];
    }
  }
}
