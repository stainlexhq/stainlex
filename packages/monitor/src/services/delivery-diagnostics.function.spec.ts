import { KeyPathService } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { AlertChannelKind } from '../enums/alert-channel-kind.enum.js';
import { AlertEventKind } from '../enums/alert-event-kind.enum.js';
import { DeliveryFailureCause } from '../enums/delivery-failure-cause.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { buildDeliveryDiagnostics } from './delivery-diagnostics.function.js';

const settingsPath = 'monitors/config.yml';
const diagnostics = new CheckFileDiagnosticService(new KeyPathService());

/** A delivery of the channel `team` with the status, attempts and reason given. */
function deliveryOf(
  status: DeliveryStatus,
  attempts: number,
  reason: string | null,
  failureCause?: DeliveryFailureCause,
): IDeliveryResult {
  return {
    channel: 'team',
    kind: AlertChannelKind.slack,
    event: AlertEventKind.failed,
    checks: ['a'],
    status,
    attempts,
    httpStatus: null,
    reason,
    claimedBy: null,
    ...(failureCause === undefined ? {} : { failureCause }),
  };
}

describe('buildDeliveryDiagnostics (F48, M17 design §5.8)', () => {
  it('raises AlertSecretMissing for a failed delivery whose channel found the secret unset, naming the variable only', () => {
    const [diagnostic, ...rest] = buildDeliveryDiagnostics(
      [
        deliveryOf(
          DeliveryStatus.failed,
          0,
          'webhook names HOOK_TEAM, which is not set or empty',
          DeliveryFailureCause.secretMissing,
        ),
      ],
      diagnostics,
      settingsPath,
    );
    expect(rest).toEqual([]);
    expect(diagnostic?.code).toBe('Monitor/AlertSecretMissing');
    expect(diagnostic?.severity).toBe(DiagnosticSeverity.error);
    expect(diagnostic?.message).toContain('HOOK_TEAM');
    expect(diagnostic?.location.config).toEqual({
      file: settingsPath,
      line: 1,
      column: 1,
      keyPath: 'channels',
    });
  });

  it('raises AlertDeliveryFailed, not AlertSecretMissing, for a failed delivery that was never attempted for another cause', () => {
    const [diagnostic] = buildDeliveryDiagnostics(
      [
        deliveryOf(
          DeliveryStatus.failed,
          0,
          'webhook secret AUDIT_SECRET is not whsec_ followed by base64',
        ),
      ],
      diagnostics,
      settingsPath,
    );
    expect(diagnostic?.code).toBe('Monitor/AlertDeliveryFailed');
  });

  it('raises AlertDeliveryFailed for a failed delivery after its attempts', () => {
    const [diagnostic] = buildDeliveryDiagnostics(
      [deliveryOf(DeliveryStatus.failed, 3, 'Slack answered HTTP 500')],
      diagnostics,
      settingsPath,
    );
    expect(diagnostic?.code).toBe('Monitor/AlertDeliveryFailed');
    expect(diagnostic?.message).toContain('Slack answered HTTP 500');
  });

  it('raises nothing for sent, notSent and deduplicated deliveries', () => {
    expect(
      buildDeliveryDiagnostics(
        [
          deliveryOf(DeliveryStatus.sent, 1, null),
          deliveryOf(DeliveryStatus.notSent, 0, 'not notifying'),
          deliveryOf(DeliveryStatus.deduplicated, 0, null),
        ],
        diagnostics,
        settingsPath,
      ),
    ).toEqual([]);
  });
});
