import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a history location is not one of the forms `--history` takes: a directory, `s3://<bucket>[/<prefix>]` or
 * `gs://<bucket>[/<prefix>]` (F48 M17, appendix §C.1), from `--history` or `STAINLEX_MONITOR_HISTORY`.
 *
 * @remarks
 * Exit `2`, a usage error: nothing runs, nothing is sent and no state is written, as for
 * `MonitorLocationInvalidException`. The message never echoes the value, which may be a URL that carries a credential.
 */
export class MonitorHistoryInvalidException extends DomainException {
  readonly code = 'invalidHistory';

  readonly exitCode = 2;

  constructor() {
    super(
      'The history location is not usable: give a directory, s3://<bucket>[/<prefix>] or gs://<bucket>[/<prefix>].',
    );
  }
}
