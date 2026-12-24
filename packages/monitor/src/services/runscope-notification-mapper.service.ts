import {
  runscopeConfirmNameAction,
  runscopeNotifyModes,
  runscopePagerDutyIntegrationType,
  runscopeRecoveredTrigger,
  runscopeReportedIntegrations,
  runscopeSlackIntegrationType,
  runscopeSlackWebhookName,
  runscopeThresholdTrigger,
} from '../constants/runscope-environment-names.constant.js';
import type { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorSlackRouteConfig } from '../interfaces/i-monitor-slack-route-config.js';
import type { IRunscopeEmails } from '../interfaces/i-runscope-emails.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IRunscopeEnvironmentSource } from '../interfaces/i-runscope-environment-source.js';
import type { IMonitorChannelConfig } from '../interfaces/i-monitor-channel-config.js';
import type { IRunscopeIntegration } from '../interfaces/i-runscope-integration.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import type { ImportSecretService } from './import-secret.service.js';
import { toSlug } from './check-name.function.js';

/** The word a channel and its variables are named from when an environment's name has no usable letters. */
const fallbackOwnerName = 'environment';

/** The action of every integration that is not converted. */
const reportedIntegrationAction =
  'Set the alert up outside stainlex, or rely on the Slack route until stainlex supports it.';

/**
 * Maps an environment's `emails` and `integrations` to a check's `notify` and `slack` (mapping page section 9);
 * its recipients, webhooks and PagerDuty integrations become channels in `RunscopeAlertChannelMapperService`.
 *
 * @remarks
 * A Slack webhook URL is a secret and is never copied: the route reads `{{env.RUNSCOPE_SLACK_WEBHOOK}}`. Every key
 * and value here is UNCONFIRMED (`shape:environment.integrations`, `integration.type:*`, `emails.notify_on:*`).
 */
export class RunscopeNotificationMapperService {
  /**
   * @param itemBuilder - builds the items.
   * @param importSecretService - names the variable the Slack webhook is read from.
   */
  constructor(
    private readonly itemBuilder: ImportItemBuilderService,
    private readonly importSecretService: ImportSecretService,
  ) {}

  /**
   * Maps `integrations`. The first Slack integration becomes the check's Slack route; a second in one environment
   * is `manual`, as is every other integration except PagerDuty, which `RunscopeAlertChannelMapperService` turns into
   * a channel.
   *
   * @param integrations - the environment's integrations; absent gives nothing.
   * @param site - the environment's site.
   * @param bucketIntegrations - every integration of the import source, this environment's included: when they
   *   hold one distinct Slack integration its route reads `{{env.RUNSCOPE_SLACK_WEBHOOK}}`; when they hold more,
   *   each reads its own variable (see {@link resolveSlackWebhookNames}), so no channel is merged into another.
   * @returns the Slack route, or `null` when there is no Slack integration, with one item per integration.
   * @remarks
   * A bucket-level pause that mutes every channel has no known field and is not read (`bucket.field:pause` in
   * `fixture-assumptions.json`).
   */
  mapIntegrations(
    integrations: readonly IRunscopeIntegration[] | undefined,
    site: IImportSite,
    bucketIntegrations: readonly IRunscopeIntegration[],
  ): IMappedValue<IMonitorSlackRouteConfig> {
    const webhookNames = this.resolveSlackWebhookNames(bucketIntegrations);
    let slack: IMonitorSlackRouteConfig | null = null;
    const items: IImportItem[] = [];
    (integrations ?? []).forEach((integration, index) => {
      const at = this.itemBuilder.child(site, 'integrations', index);
      const type = integration.integration_type ?? 'unknown';
      if (type === runscopePagerDutyIntegrationType) {
        return;
      }
      if (type !== runscopeSlackIntegrationType) {
        items.push(this.reportIntegration(type, at));
      } else if (slack === null) {
        const variable = webhookNames.get(this.toSlackKey(integration)) ?? null;
        slack = variable === null ? null : { webhook: `{{env.${variable}}}` };
        items.push(this.mapSlack(at, variable));
      } else {
        const reason = 'A second Slack integration: a check posts to one Slack route.';
        items.push(
          this.itemBuilder.manual(at, reason, 'Write a second check for the second channel.'),
        );
      }
    });
    return { value: slack, items };
  }

  /**
   * Names the variable each distinct Slack integration of the import source reads its webhook from.
   *
   * @param bucketIntegrations - every integration of the import source.
   * @returns the variable by integration key. One distinct Slack integration gives `RUNSCOPE_SLACK_WEBHOOK`. More
   *   give `RUNSCOPE_<ID>_SLACK_WEBHOOK` from each one's id, else its description, in sorted key order, a name
   *   already taken suffixed `_2`, `_3`; one with neither is left out, so its route is `manual`.
   */
  resolveSlackWebhookNames(
    bucketIntegrations: readonly IRunscopeIntegration[],
  ): ReadonlyMap<string, string> {
    const slackIntegrations = new Map(
      bucketIntegrations
        .filter((integration) => integration.integration_type === runscopeSlackIntegrationType)
        .map((integration): [string, IRunscopeIntegration] => [
          this.toSlackKey(integration),
          integration,
        ]),
    );
    const keys = [...slackIntegrations.keys()].sort();
    const [onlyKey] = keys;
    if (keys.length === 1 && onlyKey !== undefined) {
      return new Map([
        [onlyKey, this.importSecretService.toEnvironmentName(runscopeSlackWebhookName)],
      ]);
    }
    const names = new Map<string, string>();
    const taken = new Set<string>();
    for (const key of keys) {
      const integration = slackIntegrations.get(key);
      const identifier = integration?.id ?? integration?.description;
      if (identifier !== undefined) {
        const name = this.takeName(`${identifier} ${runscopeSlackWebhookName}`, taken);
        names.set(key, name);
      }
    }
    return names;
  }

  /**
   * Maps `emails`. "All runs" becomes `notify: every-run` and "all failures" `notify: failures`; "back to passing"
   * is the recovered line stainlex always posts; a consecutive-failure threshold is `manual`. The recipients become
   * an email channel (`RunscopeAlertChannelMapperService`); an object that names none is reported `manual`.
   *
   * @param emails - the environment's email settings; absent gives nothing.
   * @param site - the environment's site.
   * @returns the `notify` mode, or `null` when no trigger maps to one, with the items.
   */
  mapEmails(
    emails: IRunscopeEmails | undefined,
    site: IImportSite,
  ): IMappedValue<MonitorNotifyMode> {
    if (emails === undefined) {
      return { value: null, items: [] };
    }
    const at = this.itemBuilder.child(site, 'emails');
    const channel = (emails.recipients ?? []).some(
      ({ email }) => email !== undefined && email !== '',
    )
      ? []
      : [
          this.itemBuilder.manual(
            at,
            'No email recipient is in the export (emails.recipients is UNCONFIRMED, G7), so no email channel is written.',
            'Add an email channel to config.yml by hand, or keep the email alert in Runscope.',
          ),
        ];
    if (emails.notify_on === undefined) {
      return { value: null, items: channel };
    }
    const trigger = this.mapTrigger(emails.notify_on, this.itemBuilder.child(at, 'notify_on'));
    return { value: trigger.value, items: [...trigger.items, ...channel] };
  }

  private mapTrigger(trigger: string, at: IImportSite): IMappedValue<MonitorNotifyMode> {
    const mode = runscopeNotifyModes.get(trigger);
    const assumption = `(emails.notify_on:${trigger} is UNCONFIRMED)`;
    if (mode !== undefined) {
      const reason = `The email trigger "${trigger}" ${assumption} becomes notify: ${mode} on the Slack route.`;
      return {
        value: mode,
        items: [this.itemBuilder.withChanges(at, reason, runscopeConfirmNameAction)],
      };
    }
    if (trigger === runscopeRecoveredTrigger) {
      const reason = `The email trigger "${trigger}" ${assumption} becomes the recovered line stainlex posts to the Slack route.`;
      return {
        value: null,
        items: [this.itemBuilder.withChanges(at, reason, runscopeConfirmNameAction)],
      };
    }
    const reason =
      trigger === runscopeThresholdTrigger
        ? `The email trigger "${trigger}" ${assumption}, N consecutive failures at one location, is not converted: failure thresholds are a later phase.`
        : `The email trigger "${trigger}" is not on the mapping page.`;
    return {
      value: null,
      items: [this.itemBuilder.manual(at, reason, 'Choose notify: every-run or failures by hand.')],
    };
  }

  private mapSlack(at: IImportSite, variable: string | null): IImportItem {
    if (variable === null) {
      const reason =
        'The Slack integration has neither an id nor a description to name its webhook variable, and the import holds several Slack integrations.';
      return this.itemBuilder.manual(
        at,
        reason,
        'Add a slack route reading {{env.NAME}} by hand, with NAME set to its webhook URL.',
      );
    }
    const reason = `The Slack integration (integration.type:slack is UNCONFIRMED) becomes the check's Slack route, reading {{env.${variable}}}; the webhook URL is never copied. Runscope's message content is UNCONFIRMED and stainlex posts its own.`;
    const action = `Set ${variable} to the Slack incoming webhook URL. ${runscopeConfirmNameAction}`;
    return this.itemBuilder.withChanges(at, reason, action);
  }

  private reportIntegration(type: string, at: IImportSite): IImportItem {
    const row = runscopeReportedIntegrations.get(type);
    const reason =
      row === undefined
        ? `The integration "${type}" is not on the mapping page.`
        : `The ${type} integration (integration.type:${type} is UNCONFIRMED) is not converted: ${row}`;
    return this.itemBuilder.manual(at, reason, reportedIntegrationAction);
  }

  /**
   * What tells one Slack integration from another: its id, else its description, else its webhook URL. The URL is
   * only compared, never written.
   */
  private toSlackKey(integration: IRunscopeIntegration): string {
    return integration.id ?? integration.description ?? integration.webhook_url ?? '';
  }

  /** `RUNSCOPE_<NAME>`, suffixed `_2`, `_3` while taken; the name is added to `taken`. */
  private takeName(name: string, taken: Set<string>): string {
    const base = this.importSecretService.toEnvironmentName(name);
    let candidate = base;
    for (let suffix = 2; taken.has(candidate); suffix += 1) {
      candidate = `${base}_${suffix}`;
    }
    taken.add(candidate);
    return candidate;
  }

  /**
   * Maps the webhooks and PagerDuty integrations of one environment to channels, and reports its email recipients.
   *
   * @param ownerOf - the environment that supplies a field: the test environment when it sets it, else the shared one.
   * @returns the channels by name, or `null` when there is none, with one `withChanges` item per channel (a
   *   `manual` item for the recipients). A check running in the environment lists the names in `alerts:`.
   */
  mapChannels(
    ownerOf: (field: keyof IRunscopeEnvironment) => IRunscopeEnvironmentSource,
  ): IMappedValue<Record<string, IMonitorChannelConfig>> {
    const [emailChannels, emailItems] = this.mapEmailChannel(ownerOf('emails'));
    const [webhookChannels, webhookItems] = this.mapWebhookChannels(ownerOf('webhooks'));
    const [pagerDutyChannels, pagerDutyItems] = this.mapPagerDutyChannels(ownerOf('integrations'));
    const channels = { ...emailChannels, ...webhookChannels, ...pagerDutyChannels };
    return {
      value: Object.keys(channels).length === 0 ? null : channels,
      items: [...emailItems, ...webhookItems, ...pagerDutyItems],
    };
  }

  /** The environment's recipients, reported `manual`: no channel is written, as Runscope holds no sender address. */
  private mapEmailChannel(
    source: IRunscopeEnvironmentSource,
  ): [Record<string, IMonitorChannelConfig>, IImportItem[]] {
    const { emails } = source.environment;
    const to = [
      ...new Set(
        (emails?.recipients ?? []).flatMap(({ email }) =>
          email === undefined || email === '' ? [] : [email],
        ),
      ),
    ];
    if (to.length === 0) {
      return [{}, []];
    }
    const reason = `${String(to.length)} email recipient(s) (${to.join(', ')}; emails.recipients is UNCONFIRMED, G7) are not converted: an email channel needs a sender address, which Runscope does not hold, and the channel's from cannot read an environment variable.`;
    const action =
      'Add an email channel to config.yml with your SMTP URL as {{env.NAME}}, your sender address as from, and these recipients; list it in alerts: of the checks.';
    return [
      {},
      [
        this.itemBuilder.manual(
          this.itemBuilder.child(source.site, 'emails', 'recipients'),
          reason,
          action,
        ),
      ],
    ];
  }

  /** One signed webhook channel per URL; the URL is never read into a file. */
  private mapWebhookChannels(
    source: IRunscopeEnvironmentSource,
  ): [Record<string, IMonitorChannelConfig>, IImportItem[]] {
    const channels: Record<string, IMonitorChannelConfig> = {};
    const items: IImportItem[] = [];
    (source.environment.webhooks ?? []).forEach((_url, index) => {
      const name = this.toChannelName(source.environment, 'webhook', index);
      const url = this.toVariableName(source.environment, 'webhook url', index);
      const secret = this.toVariableName(source.environment, 'webhook secret', index);
      channels[name] = { webhook: { url: `{{env.${url}}}`, secret: `{{env.${secret}}}` } };
      const reason = `The webhook URL (shape:environment.webhooks is UNCONFIRMED) becomes the webhook channel "${name}", written only when a written check runs in this environment (else it is reported as not written): the URL is never copied, and the payload differs from Runscope's (a Standard Webhooks signed JSON event, sent when a check changes to failing and when it recovers).`;
      const action = `If the channel is written, set ${url} to the webhook URL and ${secret} to a signing secret you choose; the receiver verifies the signature with it. ${runscopeConfirmNameAction}`;
      items.push(
        this.itemBuilder.withChanges(
          this.itemBuilder.child(source.site, 'webhooks', index),
          reason,
          action,
        ),
      );
    });
    return [channels, items];
  }

  /** One PagerDuty channel per PagerDuty integration; the routing key is never read into a file. */
  private mapPagerDutyChannels(
    source: IRunscopeEnvironmentSource,
  ): [Record<string, IMonitorChannelConfig>, IImportItem[]] {
    const channels: Record<string, IMonitorChannelConfig> = {};
    const items: IImportItem[] = [];
    let ordinal = 0;
    (source.environment.integrations ?? []).forEach((integration, index) => {
      if (integration.integration_type !== runscopePagerDutyIntegrationType) {
        return;
      }
      const name = this.toChannelName(source.environment, 'pagerduty', ordinal);
      const key = this.toVariableName(source.environment, 'pagerduty routing key', ordinal);
      ordinal += 1;
      channels[name] = { pagerduty: { routingKey: `{{env.${key}}}` } };
      const reason = `The PagerDuty integration (integration.type:pagerduty and its fields are UNCONFIRMED, G7) becomes the PagerDuty channel "${name}", written only when a written check runs in this environment (else it is reported as not written), reading its routing key from {{env.${key}}}; no key is copied. An incident opens when a check changes to failing and resolves when it recovers.`;
      const action = `If the channel is written, set ${key} to the Events API v2 integration's routing key. ${runscopeConfirmNameAction}`;
      items.push(
        this.itemBuilder.withChanges(
          this.itemBuilder.child(source.site, 'integrations', index),
          reason,
          action,
        ),
      );
    });
    return [channels, items];
  }

  /** `<environment>-<kind>`, with `-2`, `-3` for the second and later of a kind. */
  private toChannelName(environment: IRunscopeEnvironment, kind: string, ordinal = 0): string {
    const slug = toSlug(this.toOwnerName(environment));
    const base = `${slug === '' ? fallbackOwnerName : slug}-${kind}`;
    return ordinal === 0 ? base : `${base}-${String(ordinal + 1)}`;
  }

  /** The name the environment is filed under (its `name`, else its `id`), which names its channels. */
  private toOwnerName(environment: IRunscopeEnvironment): string {
    return environment.name ?? environment.id ?? '';
  }

  /** `RUNSCOPE_<ENVIRONMENT>_<WHAT>`, with `_2`, `_3` for the second and later. */
  private toVariableName(environment: IRunscopeEnvironment, what: string, ordinal: number): string {
    const base = this.importSecretService.toEnvironmentName(
      `${this.toOwnerName(environment)} ${what}`,
    );
    return ordinal === 0 ? base : `${base}_${String(ordinal + 1)}`;
  }
}
