import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a command wants to publish and somebody else does so from the same database right now (F50, design part 1 §1).
 *
 * @remarks
 * Exit `1`. Nothing was written.
 */
export class PublishLeaseHeldException extends DomainException {
  readonly code = 'publishLeaseHeld';

  readonly exitCode = 1;

  /**
   * @param holder - the id of whoever publishes.
   * @param heldUntil - when it has to renew its lease, or loses it.
   */
  constructor(holder: string, heldUntil: Date) {
    super(
      `Another process publishes this page right now: \`stainlex status serve\`, or a second command. Its lease is ${holder}, until ${heldUntil.toISOString()} unless it is renewed. Nothing was written. Try again in a minute. The server publishes every change by itself.`,
    );
  }
}
