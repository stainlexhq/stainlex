import { DomainException } from '@stainlex/diagnostics';

import type { IUnwritableShapeRow } from '../interfaces/i-unwritable-shape-row.js';

/**
 * Raised by a target writer when the SDK model holds a shape that target cannot write yet, such as a
 * header parameter or a security scheme other than bearer in the M0 TypeScript writer.
 *
 * @remarks
 * An internal guard since design §3C: every such shape is found first by the writer's
 * `ITargetWriter.inspect` and reported as `Unsupported/NotYetWritten`, and a target with any is not
 * written, so reaching this means the finder missed one.
 *
 * Thrown rather than written approximately, because an SDK that silently drops a parameter or a
 * credential is worse than no SDK (P1).
 *
 * Exit `1`, never `3`: the shape comes from the user's spec and config, so reaching one is a problem
 * with the input that the user can act on, not a fault in stainlex. Every target writer throws this
 * one class, which is why it lives in writer-kit rather than in a target.
 */
export class UnwritableSdkModelException extends DomainException {
  readonly code = 'unwritableSdkModel';

  readonly exitCode = 1;

  /**
   * @param target - the target whose writer cannot write the shape, for example `typescript`.
   * @param subject - what could not be written, for example `method accounts.retrieve`.
   * @param reason - what about it the writer does not support yet.
   * @param row - the refusal registry row the reason comes from (task 1312), which a writer whose
   *   scope check turns this into a shape (Python's) refuses the subject through; absent for an
   *   internal guard no scope check catches.
   */
  constructor(
    readonly target: string,
    readonly subject: string,
    readonly reason: string,
    readonly row?: IUnwritableShapeRow,
  ) {
    super(`The ${target} target cannot write ${subject} yet: ${reason}`);
  }
}
