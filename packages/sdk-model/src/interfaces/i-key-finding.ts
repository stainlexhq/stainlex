/**
 * One finding about a config key or a method, before it is located: its code, the problem worded
 * to complete the caller's sentence, and the maintainer text behind it (task 1312).
 */
export interface IKeyFinding {
  /** The catalogued code, for example `Config/NotYetHonoured`. */
  code: string;
  /** The problem, worded to complete the caller's sentence, for example `a webhook_unwrap method has no documented snippet yet`. */
  problem: string;
  /**
   * Maintainer text, the owner behind the finding, which goes in the diagnostic's `detail`, never
   * its message (design v1 §5.3); absent for none.
   */
  detail?: string;
}
