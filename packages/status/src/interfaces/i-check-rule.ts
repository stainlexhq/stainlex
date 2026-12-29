/** The time a component's checks are judged at, and its two waiting times (F50, design part 2 §6.4). */
export interface ICheckRule {
  /** Now, in milliseconds since 1970. */
  nowMs: number;
  /** How far apart two failures in a row must be to confirm a failure: `confirmMs` of the component. */
  confirmMs: number;
  /** How long nothing may have failed before a failure is over: `clearMs` of the component. */
  clearMs: number;
}
