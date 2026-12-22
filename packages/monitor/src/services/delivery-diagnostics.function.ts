import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { settingsChannelsKeyPath } from '../constants/monitor-settings.constant.js';
import { DeliveryFailureCause } from '../enums/delivery-failure-cause.enum.js';
import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';

/**
 * Raises one Error per failed delivery (F48, M17 design §5.8, appendix §G, ruling R48): `Monitor/AlertSecretMissing`
 * when its channel found the `{{env.NAME}}` secret unset (`failureCause`), `Monitor/AlertDeliveryFailed` for every
 * other failure, whose redacted reason says why. The reason names a variable, never its value.
 *
 * @param deliveries - the run's deliveries.
 * @param diagnostics - builds the diagnostics.
 * @param settingsPath - `monitors/config.yml`, where the channels are declared.
 * @returns the diagnostics, one per failed delivery, in the deliveries' order; none when every delivery was sent or
 *   not sent on purpose.
 */
export function buildDeliveryDiagnostics(
  deliveries: readonly IDeliveryResult[],
  diagnostics: CheckFileDiagnosticService,
  settingsPath: string,
): IDiagnostic[] {
  const location = { file: settingsPath, line: 1, column: 1, keyPath: settingsChannelsKeyPath };
  return deliveries
    .filter(({ status }) => status === DeliveryStatus.failed)
    .map(({ channel, failureCause, reason }) =>
      failureCause === DeliveryFailureCause.secretMissing
        ? diagnostics.build(
            'Monitor/AlertSecretMissing',
            DiagnosticSeverity.error,
            `Channel ${channel} sent nothing: ${reason ?? 'its secret is not set'}.`,
            location,
          )
        : diagnostics.build(
            'Monitor/AlertDeliveryFailed',
            DiagnosticSeverity.error,
            `Channel ${channel} did not deliver a message: ${reason ?? 'not delivered'}.`,
            location,
          ),
    );
}
