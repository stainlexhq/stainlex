import type { StatusMailVerdict } from '../enums/status-mail-verdict.enum.js';

/** What one attempt to send one email came to (F50, design part 1 §3). */
export interface IStatusMailOutcome {
  /** What the provider said. */
  verdict: StatusMailVerdict;
  /** Why it was not accepted, in the provider's words with every address and secret removed; `null` when it was. */
  reason: string | null;
}
