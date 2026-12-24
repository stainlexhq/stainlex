/**
 * The targets an extension scan judges `Config/NotYetHonoured` severity by (F2 tiers).
 */
export interface IExtensionScanTargets {
  /** The targets the config enables, shipped or not. */
  enabledTargets: readonly string[];
  /**
   * The enabled targets that also have a writer. Besides the verdicts, they drive output (media-type
   * choice, README example fit, naming overrides), so `build --target` never narrows them (D110).
   */
  generatedTargets: readonly string[];
  /**
   * The generated targets this run builds, which alone a verdict counts: under `build --target`
   * only the selected ones (R41, R44). Absent when no target was selected, so every generated
   * target counts.
   */
  verdictTargets?: readonly string[];
}
