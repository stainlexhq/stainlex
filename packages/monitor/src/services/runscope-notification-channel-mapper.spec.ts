import { describe, expect, it } from 'vitest';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IRunscopeEnvironmentSource } from '../interfaces/i-runscope-environment-source.js';
import { notificationMapper } from './runscope-mapper.spec-support.js';

const site: IImportSite = {
  testName: 'environments',
  stepIndex: null,
  sourcePath: '/environments/0',
};
const sentinelUrl = 'https://hooks.monitor.invalid/SENTINEL_WEBHOOK_URL_7';
const sentinelKey = 'SENTINEL_ROUTING_KEY_0123456789abcdef';

/** The owner lookup of one environment named `Production`, which supplies every field. */
const ownerOf = (
  settings: Pick<IRunscopeEnvironment, 'emails' | 'webhooks' | 'integrations'>,
): (() => IRunscopeEnvironmentSource) => {
  const source = {
    environment: { name: 'Production', initial_variables: {}, ...settings },
    site,
  };
  return () => source;
};

describe('RunscopeNotificationMapperService alert channels (M17 task 1244, appendix F)', () => {
  it('writes an email channel with the recipients and no secret', () => {
    const mapped = notificationMapper.mapChannels(
      ownerOf({
        emails: {
          notify_on: 'failures',
          recipients: [
            { email: 'ops@example.com' },
            { email: 'ops@example.com' },
            { name: 'no address' },
            { email: 'dev@example.com' },
          ],
        },
      }),
    );
    expect(mapped.value).toEqual({
      'production-email': {
        email: {
          smtp: '{{env.RUNSCOPE_SMTP_URL}}',
          from: 'set-sender@example.invalid',
          to: ['ops@example.com', 'dev@example.com'],
        },
      },
    });
    expect(mapped.items).toHaveLength(1);
    expect(mapped.items[0]).toMatchObject({
      sourcePath: '/environments/0/emails/recipients',
      conversion: ImportConversion.withChanges,
    });
    expect(mapped.items[0]?.action).toContain('RUNSCOPE_SMTP_URL');
  });

  it('writes no email channel when no recipient is named', () => {
    const mapped = notificationMapper.mapChannels(
      ownerOf({ emails: { notify_on: 'all', recipients: [] } }),
    );
    expect(mapped).toEqual({ value: null, items: [] });
  });

  it('moves a webhook URL to an environment reference and never copies it', () => {
    const mapped = notificationMapper.mapChannels(
      ownerOf({ webhooks: [sentinelUrl, `${sentinelUrl}2`] }),
    );
    expect(mapped.value).toEqual({
      'production-webhook': {
        webhook: {
          url: '{{env.RUNSCOPE_PRODUCTION_WEBHOOK_URL}}',
          secret: '{{env.RUNSCOPE_PRODUCTION_WEBHOOK_SECRET}}',
        },
      },
      'production-webhook-2': {
        webhook: {
          url: '{{env.RUNSCOPE_PRODUCTION_WEBHOOK_URL_2}}',
          secret: '{{env.RUNSCOPE_PRODUCTION_WEBHOOK_SECRET_2}}',
        },
      },
    });
    expect(mapped.items.map((item) => item.conversion)).toEqual([
      ImportConversion.withChanges,
      ImportConversion.withChanges,
    ]);
    expect(JSON.stringify(mapped)).not.toContain('SENTINEL_WEBHOOK_URL_7');
  });

  it('moves a PagerDuty routing key to an environment reference', () => {
    const mapped = notificationMapper.mapChannels(
      ownerOf({
        integrations: [
          { integration_type: 'slack', webhook_url: 'https://hooks.slack.com/x' },
          { integration_type: 'pagerduty', webhook_url: sentinelKey, id: sentinelKey },
        ],
      }),
    );
    expect(mapped.value).toEqual({
      'production-pagerduty': {
        pagerduty: { routingKey: '{{env.RUNSCOPE_PRODUCTION_PAGERDUTY_ROUTING_KEY}}' },
      },
    });
    expect(mapped.items[0]).toMatchObject({
      sourcePath: '/environments/0/integrations/1',
      conversion: ImportConversion.withChanges,
    });
    expect(JSON.stringify(mapped)).not.toContain(sentinelKey);
  });
});
