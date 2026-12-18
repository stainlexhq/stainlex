/**
 * The Runscope `step_type` values raw 10 section 1.2 names. `request` and `subtest` are confirmed by an export (the
 * example gist, and a real 2019 bucket export, mapping page dated 2026-12-12); the newer types are in
 * `runscopeNewerStepTypes`.
 */
export enum RunscopeStepType {
  /** An HTTP request. */
  request = 'request',
  /** A wait. */
  pause = 'pause',
  /** A condition: its embedded steps run when a comparison holds; a condition block. */
  condition = 'condition',
  /** A call to another test; no phase 1 equivalent. */
  subtest = 'subtest',
  /** A Ghost Inspector step; needs a connected account. */
  ghost = 'ghost',
  /** A Ghost Inspector step as RS-API spells it (design §1.3); no phase 1 equivalent. */
  ghostInspector = 'ghost-inspector',
}
