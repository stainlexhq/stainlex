import type { JsonValue } from '@stainlex/config';

import { TemplateTokenKind } from '../enums/template-token-kind.enum.js';
import type { IMonitorChannelConfig } from '../interfaces/i-monitor-channel-config.js';
import type { IMonitorCheckFile } from '../interfaces/i-monitor-check-file.js';
import type { IMonitorEnvironmentsFile } from '../interfaces/i-monitor-environments-file.js';
import type { IMonitorRequestConfig } from '../interfaces/i-monitor-request-config.js';
import type { IMonitorSettingsFile } from '../interfaces/i-monitor-settings-file.js';
import type { IMonitorStepConfig } from '../interfaces/i-monitor-step-config.js';
import type { TemplateParserService } from './template-parser.service.js';

/** Lists the environment variables a check file reads. */
export class CheckEnvironmentNameService {
  /** @param templateParserService - finds `{{env.NAME}}` in a text. */
  constructor(private readonly templateParserService: TemplateParserService) {}

  /**
   * Lists every `{{env.NAME}}` in a check: the Slack webhook, the variables, and each step's request, `with`
   * arguments, assertion values and scripts. A `\{{env.NAME}}` is literal text, not a reference.
   *
   * @param file - the validated document.
   * @returns the names without repeats, sorted.
   */
  collect(file: IMonitorCheckFile): string[] {
    const texts = [
      file.slack?.webhook ?? '',
      ...Object.values(file.variables ?? {}),
      ...file.steps.flatMap((step) => this.listStepTexts(step)),
    ];
    const names = texts
      .flatMap((text) => this.templateParserService.parse(text))
      .filter((token) => token.kind === TemplateTokenKind.environment)
      .map((token) => token.text);
    return [...new Set(names)].sort();
  }

  /**
   * Lists every `{{env.NAME}}` in an environments file: each environment's base URL, variables and headers.
   *
   * @param file - the validated environments file, or `null` when the directory has none.
   * @returns the names without repeats, sorted.
   */
  collectFromEnvironments(file: IMonitorEnvironmentsFile | null): string[] {
    const texts = Object.values(file?.environments ?? {}).flatMap((environment) => [
      environment.baseUrl ?? '',
      ...this.listMapValues(environment.variables),
      ...this.listMapValues(environment.headers),
    ]);
    const names = texts
      .flatMap((text) => this.templateParserService.parse(text))
      .filter((token) => token.kind === TemplateTokenKind.environment)
      .map((token) => token.text);
    return [...new Set(names)].sort();
  }

  /**
   * Lists every `{{env.NAME}}` in `config.yml`: each channel's Slack webhook, SMTP URL, routing key, webhook URL and
   * signing secret, and the heartbeat URLs (M17 appendix §B).
   *
   * @param settings - the validated settings file; `{}` when the directory has none.
   * @returns the names without repeats, sorted.
   */
  collectFromSettings(settings: IMonitorSettingsFile): string[] {
    const channels = Object.values(settings.channels ?? {});
    const texts = [
      ...channels.flatMap((channel) => this.listChannelTexts(channel)),
      settings.heartbeat?.url ?? '',
      settings.heartbeat?.failUrl ?? '',
    ];
    const names = texts
      .flatMap((text) => this.templateParserService.parse(text))
      .filter((token) => token.kind === TemplateTokenKind.environment)
      .map((token) => token.text);
    return [...new Set(names)].sort();
  }

  /** Every text of one alert channel that can hold a template: its Slack webhook, SMTP URL, routing key, webhook URL and secret. */
  private listChannelTexts(channel: IMonitorChannelConfig): string[] {
    return [
      channel.slack?.webhook,
      channel.email?.smtp,
      channel.pagerduty?.routingKey,
      channel.webhook?.url,
      channel.webhook?.secret,
    ].filter((text) => text !== undefined);
  }

  /** Every text of one step that can hold a template, a condition block's `if` and steps included. */
  private listStepTexts(step: IMonitorStepConfig): string[] {
    return [
      ...this.listBlockTexts(step),
      ...(step.request === undefined ? [] : this.listRequestTexts(step.request)),
      ...this.listJsonTexts(step.with),
      ...(step.assert ?? [])
        .map((assertion) => assertion.value)
        .filter((value) => typeof value === 'string'),
      ...this.listMapValues(step.variables),
      step.scripts?.before ?? '',
      step.scripts?.after ?? '',
    ];
  }

  /** A condition block's `left`, a string `right` and every text of its steps; empty for any other step. */
  private listBlockTexts(step: IMonitorStepConfig): string[] {
    if (step.if === undefined) {
      return [];
    }
    return [
      step.if.left,
      ...[step.if.right].filter((right) => typeof right === 'string'),
      ...(step.steps ?? []).flatMap((inner) => this.listStepTexts(inner)),
    ];
  }

  /** Every text of a request that can hold a template. */
  private listRequestTexts(request: IMonitorRequestConfig): string[] {
    return [
      ...this.listMapValues(request.headers),
      request.basicAuth?.username ?? '',
      request.basicAuth?.password ?? '',
      ...this.listMapValues(request.query),
      ...this.listMapValues(request.form),
      ...(request.multipart ?? []).flatMap((part) => [part.value, part.fileName ?? '']),
      ...[request.url, request.path, request.text].filter((text) => text !== undefined),
      ...this.listJsonTexts(request.json),
    ];
  }

  /** The values of a string map that may be absent. */
  private listMapValues(map: Readonly<Record<string, string>> | undefined): string[] {
    return Object.values(map ?? {});
  }

  /** Every string inside a JSON value, nested ones included. */
  private listJsonTexts(value: JsonValue | undefined): string[] {
    if (typeof value === 'string') {
      return [value];
    }
    if (typeof value !== 'object' || value === null) {
      return [];
    }
    return Object.values(value).flatMap((member) => this.listJsonTexts(member));
  }
}
