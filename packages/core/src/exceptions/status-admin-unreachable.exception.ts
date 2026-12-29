import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when the admin gives no answer that can be used (F50, design appendix 2 §H).
 *
 * @remarks
 * Exit `1`. The command line adds what to run in its place.
 */
export class StatusAdminUnreachableException extends DomainException {
  readonly code = 'Status/AdminUnreachable';

  readonly exitCode = 1;

  /**
   * @param adminAddress - the admin.
   * @param reason - what came in place of an answer.
   * @param isMaybeSaved - whether a change was sent, so that it may have been saved all the same.
   */
  constructor(
    readonly adminAddress: string,
    readonly reason: string,
    readonly isMaybeSaved: boolean,
  ) {
    super(
      `The admin at ${adminAddress} does not answer: ${reason}. ${isMaybeSaved ? 'The change was sent, and may have been saved. Look at your status page first: if it is there, or comes within a minute, do not make it again.' : 'Nothing was changed.'}`,
    );
  }
}
