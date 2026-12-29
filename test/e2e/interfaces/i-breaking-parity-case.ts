/** One spec or config change, most from the product evaluation's SC set, replayed by `m18-breaking-parity` (task 1360). */
export interface IBreakingParityCase {
  /** The SC case, `10a` to `10i3`, or a `resource-` case of stainlex's own. */
  readonly name: string;
  /** Edits committed with the baseline before the case, by file path; usually none. */
  readonly baseEdits: Readonly<Record<string, (text: string) => string>>;
  /** The case's own edits, left in the working tree as the head, by file path. */
  readonly headEdits: Readonly<Record<string, (text: string) => string>>;
  /**
   * The one verdict every target that shows the change gives: `true` breaking, `false` not, `null`
   * when the change touches no public surface at all.
   */
  readonly isBreaking: boolean | null;
  /** The targets where the change does not show, each with why (ruling Q4 (a)). */
  readonly invisible: Readonly<Record<string, string>>;
}
