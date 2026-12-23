/**
 * One patch `lint --fix` applied to the config: one line in the pretty output and one entry of
 * `applied` in `--format json` (M18 task 1365, design 3 §11.5).
 */
export interface IAppliedPatch {
  /** The code of the diagnostic whose patch it was, for example `Config/DefaultApplied`. */
  code: string;
  /** What the patch did, as a clause that starts with a verb: ``added `readme: {}` ``. */
  description: string;
}
