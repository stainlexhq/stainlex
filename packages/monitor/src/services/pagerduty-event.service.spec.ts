import { describe, expect, it } from 'vitest';

import { PagerDutyEventAction } from '../enums/pagerduty-event-action.enum.js';
import { PagerDutyEventStatus } from '../enums/pagerduty-event-status.enum.js';
import { PagerDutySeverity } from '../enums/pagerduty-severity.enum.js';
import type { IPagerDutyIncidentSource } from '../interfaces/i-pagerduty-incident-source.js';
import { PagerDutyEventService } from './pagerduty-event.service.js';

const service = new PagerDutyEventService();
const routingKey = 'routing-key-value';

function source(overrides: Partial<IPagerDutyIncidentSource> = {}): IPagerDutyIncidentSource {
  return {
    checkName: 'checkout',
    summary: 'step 2 "Create order": expected status 201, got 500',
    stepLabel: 'Create order',
    failure: 'expected status 201, got 500',
    runId: '20261218T090000Z-ab12',
    location: 'eu-west',
    label: 'nightly',
    startedAt: '2026-12-18T09:00:00.000Z',
    ...overrides,
  };
}

describe('PagerDutyEventService (F48, M17 task 1221)', () => {
  it('builds a trigger per appendix §D.1 with the defaults', () => {
    expect(service.toTriggerEvent(routingKey, undefined, undefined, source())).toEqual({
      routing_key: routingKey,
      event_action: PagerDutyEventAction.trigger,
      dedup_key: 'stainlex/checkout',
      payload: {
        summary: 'step 2 "Create order": expected status 201, got 500',
        source: 'eu-west · nightly',
        severity: PagerDutySeverity.error,
        timestamp: '2026-12-18T09:00:00.000Z',
        component: 'checkout',
        custom_details: {
          stepLabel: 'Create order',
          failure: 'expected status 201, got 500',
          runId: '20261218T090000Z-ab12',
          location: 'eu-west',
        },
      },
    });
  });

  it('uses the channel severity and prefix, and the same dedup key to resolve', () => {
    const trigger = service.toTriggerEvent(
      routingKey,
      PagerDutySeverity.critical,
      'shop',
      source(),
    );
    expect(trigger.payload?.severity).toBe(PagerDutySeverity.critical);
    expect(service.toResolveEvent(routingKey, 'shop', 'checkout')).toEqual({
      routing_key: routingKey,
      event_action: PagerDutyEventAction.resolve,
      dedup_key: trigger.dedup_key,
    });
  });

  it('cuts the dedup key to 255 and the summary to 1,024 characters', () => {
    const checkName = 'c'.repeat(300);
    const trigger = service.toTriggerEvent(
      routingKey,
      undefined,
      undefined,
      source({ checkName, summary: 's'.repeat(2000) }),
    );
    expect(trigger.dedup_key).toHaveLength(255);
    expect(trigger.dedup_key.startsWith('stainlex/ccc')).toBe(true);
    expect(service.toResolveEvent(routingKey, undefined, checkName).dedup_key).toBe(
      trigger.dedup_key,
    );
    expect(trigger.payload?.summary).toHaveLength(1024);
    expect(trigger.payload?.summary.endsWith('…')).toBe(true);
    expect(
      service.toTriggerEvent(
        routingKey,
        undefined,
        undefined,
        source({ summary: 's'.repeat(1024) }),
      ).payload?.summary,
    ).toBe('s'.repeat(1024));
  });

  it('does not retry a 400', () => {
    expect(service.toEventStatus(202)).toBe(PagerDutyEventStatus.delivered);
    expect(service.toEventStatus(400)).toBe(PagerDutyEventStatus.refused);
    expect(service.toEventStatus(404)).toBe(PagerDutyEventStatus.refused);
    expect(service.toEventStatus(429)).toBe(PagerDutyEventStatus.retryable);
    expect(service.toEventStatus(500)).toBe(PagerDutyEventStatus.retryable);
    expect(service.toEventStatus(503)).toBe(PagerDutyEventStatus.retryable);
    expect(service.toEventStatus(null)).toBe(PagerDutyEventStatus.retryable);
  });
});
