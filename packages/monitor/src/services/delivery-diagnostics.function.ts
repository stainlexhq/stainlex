import { DiagnosticSeverity, type IConfigLocation, type IDiagnostic } from '@stainlex/diagnostics';

import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import type { IDeliveryResult } from '../interfaces/i-delivery-result.js';
import type { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';

/**
 * Raises one Error per failed delivery (F48, M17 design §5.8, appendix §G): `Monitor/AlertSecretMissing` for a
 * message never attempted because the channel's `{{env.NAME}}` is unset, `Monitor/AlertDeliveryFailed` for one the
 * channel did not accept after its retries. The delivery's reason is already redacted by its channel: it names the
 * variable, never its value.
 *
 * @param deliveries - the run's deliveries.
 * @param diagnostics - builds the diagnostics.
 * @param location - `monitors/config.yml`, where the channels are declared.
 * @returns the diagnostics, one per failed delivery, in the deliveries' order; none when every delivery was sent or
 *   not attempted on purpose.
 */
export function buildDeliveryDiagnostics(
  deliveries: readonly IDeliveryResult[],
  diagnostics: CheckFileDiagnosticService,
  location: IConfigLocation,
): IDiagnostic[] {
  return deliveries
    .filter(({ status }) => status === DeliveryStatus.failed)
    .map(({ channel, attempts, reason }) =>
      diagnostics.build(
        attempts === 0 ? 'Monitor/AlertSecretMissing' : 'Monitor/AlertDeliveryFailed',
        DiagnosticSeverity.error,
        attempts === 0
          ? `Channel ${channel} was not sent to: ${reason ?? 'its secret is not set'}.`
          : `Channel ${channel} did not accept a message after ${String(attempts)} attempt(s): ${reason ?? 'not delivered'}.`,
        location,
      ),
    );
}
