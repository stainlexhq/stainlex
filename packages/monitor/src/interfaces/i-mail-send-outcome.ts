/**
 * What one send through an SMTP relay came to (F48, M17 design §5.5).
 *
 * @remarks
 * Mirrors `ISlackDeliveryOutcome`: the transport makes one attempt per call, and retrying is the caller's rule.
 */
export interface IMailSendOutcome {
  /** Whether the relay accepted the message. */
  isDelivered: boolean;
  /** The SMTP reply code the relay refused with (a 5xx or 4xx); `null` when it accepted or no reply arrived. */
  replyCode: number | null;
  /**
   * Whether trying again cannot help: a `5xx` reply, an unset or unusable SMTP URL, a relay without STARTTLS, or a
   * runner that cannot send email. A `4xx` reply or a network error is not permanent. `false` when it was delivered.
   */
  isPermanent: boolean;
  /** Why it was not delivered, with the SMTP URL removed; `null` when it was. */
  reason: string | null;
}
