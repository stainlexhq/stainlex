import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a location id is outside `monitorLocationPattern`: `--location` or `STAINLEX_MONITOR_LOCATION` (F48 M17,
 * design 2 §7.3).
 *
 * @remarks
 * Exit `2`, a usage error: nothing runs, nothing is sent and no state is written. The code follows
 * `MonitorCheckUnknownException`'s camelCase usage-error codes, as the diagnostics catalogue has no row for it.
 */
export class MonitorLocationInvalidException extends DomainException {
  readonly code = 'invalidLocation';

  readonly exitCode = 2;

  /** @param location - the value given, which is not a valid location id. */
  constructor(readonly location: string) {
    super(
      `"${location}" is not a valid location: use 1 to 32 lower-case letters, digits or hyphens, starting with a letter or digit.`,
    );
  }
}
