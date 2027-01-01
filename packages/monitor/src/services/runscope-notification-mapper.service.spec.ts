import { describe, expect, it } from 'vitest';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IRunscopeEmails } from '../interfaces/i-runscope-emails.js';
import { notificationMapper } from './runscope-mapper.spec-support.js';

const site: IImportSite = { testName: 'checkout', stepIndex: null, sourcePath: '/environments/0' };
const slackUrl = 'https://hooks.slack.com/services/TSENTINEL/BSENTINEL/SENTINEL_SLACK_9';
const mapEmails = (emails: IRunscopeEmails): ReturnType<typeof notificationMapper.mapEmails> =>
  notificationMapper.mapEmails(emails, site);
const triggerItem = (items: readonly IImportItem[]): IImportItem | undefined =>
  items.find((item) => item.sourcePath === '/environments/0/emails/notify_on');

describe('RunscopeNotificationMapperService (mapping page section 9)', () => {
  it('maps a Slack integration to the Slack route reading RUNSCOPE_SLACK_WEBHOOK, with changes', () => {
    const integrations = [{ integration_type: 'slack', webhook_url: slackUrl }];
    const mapped = notificationMapper.mapIntegrations(integrations, site, integrations);
    expect(mapped.value).toEqual({ webhook: '{{env.RUNSCOPE_SLACK_WEBHOOK}}' });
    expect(mapped.items[0]).toMatchObject({
      sourcePath: '/environments/0/integrations/0',
      conversion: ImportConversion.withChanges,
    });
    expect(mapped.items[0]?.action).toContain('RUNSCOPE_SLACK_WEBHOOK');
    expect(JSON.stringify(mapped)).not.toContain('SENTINEL_SLACK_9');
  });

  it('reports a second Slack integration as manual', () => {
    const integrations = [
      { id: 'ops', integration_type: 'slack', webhook_url: slackUrl },
      { id: 'payments', integration_type: 'slack', webhook_url: `${slackUrl}0` },
    ];
    const mapped = notificationMapper.mapIntegrations(integrations, site, integrations);
    expect(mapped.value).toEqual({ webhook: '{{env.RUNSCOPE_OPS_SLACK_WEBHOOK}}' });
    expect(mapped.items.map((item) => item.conversion)).toEqual([
      ImportConversion.withChanges,
      ImportConversion.manual,
    ]);
  });

  it('keeps RUNSCOPE_SLACK_WEBHOOK when the bucket holds one distinct Slack integration', () => {
    const integration = { id: 'ops', integration_type: 'slack', webhook_url: slackUrl };
    const mapped = notificationMapper.mapIntegrations([integration], site, [
      integration,
      { ...integration },
      { integration_type: 'pagerduty' },
    ]);
    expect(mapped.value).toEqual({ webhook: '{{env.RUNSCOPE_SLACK_WEBHOOK}}' });
  });

  it('names one webhook variable per Slack integration when the bucket holds several', () => {
    const bucket = [
      { id: 'payments', integration_type: 'slack', webhook_url: `${slackUrl}1` },
      { description: 'Ops alerts', integration_type: 'slack', webhook_url: `${slackUrl}2` },
      { id: 'ops-alerts', integration_type: 'slack', webhook_url: `${slackUrl}3` },
      { integration_type: 'slack', webhook_url: `${slackUrl}4` },
    ];
    const names = notificationMapper.resolveSlackWebhookNames(bucket);
    expect([...names.values()]).toEqual([
      'RUNSCOPE_OPS_ALERTS_SLACK_WEBHOOK',
      'RUNSCOPE_OPS_ALERTS_SLACK_WEBHOOK_2',
      'RUNSCOPE_PAYMENTS_SLACK_WEBHOOK',
    ]);
    const routes = bucket.map((integration) =>
      notificationMapper.mapIntegrations([integration], site, bucket),
    );
    expect(routes.map((route) => route.value?.webhook ?? null)).toEqual([
      '{{env.RUNSCOPE_PAYMENTS_SLACK_WEBHOOK}}',
      '{{env.RUNSCOPE_OPS_ALERTS_SLACK_WEBHOOK}}',
      '{{env.RUNSCOPE_OPS_ALERTS_SLACK_WEBHOOK_2}}',
      null,
    ]);
    expect(routes[0]?.items[0]?.conversion).toBe(ImportConversion.withChanges);
    expect(routes[0]?.items[0]?.action).toContain('RUNSCOPE_PAYMENTS_SLACK_WEBHOOK');
    expect(routes[3]?.items[0]?.conversion).toBe(ImportConversion.manual);
    expect(JSON.stringify([routes, [...names]])).not.toContain('SENTINEL_SLACK_9');
  });

  it('maps the email trigger "all runs" to notify: every-run, with changes', () => {
    const mapped = mapEmails({ notify_on: 'all', notify_all: true });
    expect(mapped.value).toBe(MonitorNotifyMode.everyRun);
    expect(triggerItem(mapped.items)?.conversion).toBe(ImportConversion.withChanges);
    expect(triggerItem(mapped.items)?.reason).toContain('"all" becomes notify: every-run');
  });

  it('maps the email trigger "all failures" to notify: failures, with changes', () => {
    const mapped = mapEmails({ notify_on: 'failures' });
    expect(mapped.value).toBe(MonitorNotifyMode.failures);
    expect(triggerItem(mapped.items)?.conversion).toBe(ImportConversion.withChanges);
  });

  it('reports the email trigger "N consecutive failures at one location" as manual', () => {
    const mapped = mapEmails({ notify_on: 'threshold', notify_threshold: 3 });
    expect(mapped.value).toBeNull();
    expect(triggerItem(mapped.items)?.conversion).toBe(ImportConversion.manual);
    expect(triggerItem(mapped.items)?.reason).toContain('stainlex has no failure threshold yet');
  });

  it('maps the email trigger "back to passing" to the recovered Slack line, with changes', () => {
    const mapped = mapEmails({ notify_on: 'recovered' });
    expect(mapped.value).toBeNull();
    expect(triggerItem(mapped.items)?.conversion).toBe(ImportConversion.withChanges);
    expect(triggerItem(mapped.items)?.reason).toContain('recovered');
  });

  it('reports an emails object that names no recipient as manual', () => {
    const mapped = mapEmails({ notify_threshold: 1, notify_all: false });
    expect(mapped.value).toBeNull();
    expect(mapped.items).toHaveLength(1);
    expect(mapped.items[0]).toMatchObject({
      sourcePath: '/environments/0/emails',
      conversion: ImportConversion.manual,
    });
  });

  it('leaves the email channel to the channel mapper when recipients are named', () => {
    const mapped = mapEmails({ notify_threshold: 1, recipients: [{ email: 'ops@example.com' }] });
    expect(mapped.items).toEqual([]);
  });

  it('leaves a PagerDuty integration to the channel mapper', () => {
    const integrations = [{ integration_type: 'pagerduty' }];
    const mapped = notificationMapper.mapIntegrations(integrations, site, integrations);
    expect(mapped).toEqual({ value: null, items: [] });
  });

  it('reports an email trigger not on the mapping page as manual', () => {
    expect(triggerItem(mapEmails({ notify_on: 'weekly-digest' }).items)?.conversion).toBe(
      ImportConversion.manual,
    );
  });

  it.each([
    ['VictorOps, OpsGenie, ServiceNow', ['victorops', 'opsgenie', 'servicenow']],
    ['Microsoft Teams (Preview)', ['msteams']],
    ['Grove, Zapier', ['grove', 'zapier']],
    ['Datadog, Splunk On-Call (historical)', ['datadog', 'splunk-on-call']],
    ['HipChat, New Relic, Jira', ['hipchat', 'newrelic', 'jira']],
  ])('reports %s as manual', (_row, types) => {
    const integrations = types.map((type) => ({
      integration_type: type,
      webhook_url: `https://hooks.monitor.invalid/${type}`,
    }));
    const mapped = notificationMapper.mapIntegrations(integrations, site, integrations);
    expect(mapped.value).toBeNull();
    expect(mapped.items.map((item) => item.conversion)).toEqual(
      types.map(() => ImportConversion.manual),
    );
    types.forEach((type, index) => {
      expect(mapped.items[index]?.reason).toContain(`The ${type} integration is not converted`);
    });
    expect(JSON.stringify(mapped)).not.toContain('hooks.monitor.invalid');
  });

  it('reports an integration not on the mapping page with the type found', () => {
    const integrations = [{ integration_type: 'pigeon' }];
    const mapped = notificationMapper.mapIntegrations(integrations, site, integrations);
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
    expect(mapped.items[0]?.reason).toContain('"pigeon"');
  });
});
