/** A subscription that the link in an email leads to (F50, design part 2 §10.1). It has no address: no page needs it. */
export interface ISubscription {
  /** Whether the person has confirmed it. */
  isActive: boolean;
  /** When they asked last, in milliseconds since 1970. By it a later choice is told from the one that was shown. */
  createdAt: number;
  /** The words they agree to by the button. */
  consentText: string;
}
