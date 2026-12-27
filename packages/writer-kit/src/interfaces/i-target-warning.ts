import type { DiagnosticSeverity } from '@stainlex/diagnostics';

/**
 * A finding a target writer raises about what it writes, found before anything is written, beside
 * the shapes it cannot write (`IUnwritableShape`).
 *
 * @remarks
 * Unlike a shape, a finding never stops the target from being built: core raises it at its
 * `severity`, Warning when it carries none, and builds the target as usual. Core raises a Warning
 * only for a target with no shape, as a blocked target is not written; a Note or an Error is raised
 * beside the shapes too, because a catalogued code such as `Go/NameNotAllowed` (Note) or
 * `Python/RequestParamShadowsDefault` (Error) always comes with the shape it explains (task 417). An
 * Error therefore pairs with a shape, which is what stops the target. Codes include the
 * stainlex-only `Test/ValueOmitted` (F35, D4): a test value with no valid derivation was left out of
 * a test, or the test was generated as skipped.
 */
export interface ITargetWarning {
  /** The catalogued diagnostic code, for example `Test/ValueOmitted`. */
  code: string;
  /**
   * The catalogued severity the code is raised at, which the diagnostics catalogue must allow for
   * it, or absent for a Warning.
   */
  severity?: DiagnosticSeverity;
  /** The JSON pointer of the spec node it comes from, which locates the finding, or `null`. */
  specPointer: string | null;
  /**
   * The config key it comes from, which locates it when it has no spec node, for example
   * `readme.example_requests.default`; absent or `null` for none, when it is located at
   * `targets.<target>`. A key the config does not hold falls back the same way.
   */
  configKeyPath?: string | null;
  /** What happened, naming its subject, for example `method pets.create: tag … is left out`. */
  description: string;
  /**
   * Why, worded to follow `because`, with no name of a method or a field, so that findings of many methods
   * can be counted by it (R-N); absent when only the description says it.
   */
  cause?: string;
  /**
   * Maintainer text: the owner, the phase or the evidence behind the finding, which core puts in
   * the diagnostic's `detail`, never its message (design v1 §5.3, task 1312); absent for none.
   */
  detail?: string;
}
