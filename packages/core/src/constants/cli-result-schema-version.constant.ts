/**
 * The version of the `--format json` result schema that `stainlex schema --result` prints, and the
 * `schemaVersion` every result carries (F42).
 *
 * @remarks
 * Bumped only on a breaking change: a key removed, renamed or retyped, or a value a consumer could
 * not have accepted before. An added optional key is not breaking.
 *
 * Version 2 (M3 task 231, ruling OM-5): a diagnostic may carry `patch` (F4), which the closed v1
 * diagnostic schema refuses.
 *
 * Version 3 (M6 task 543): a diagnostic's location carries `surface` (F41), which the closed v2
 * diagnostic schema refuses.
 *
 * Version 4 (M5 task 401): a conformance result's `isPassed` is renamed and retyped to `outcome`, one
 * of five (F20), and the conformance document gains `exceptedRows`.
 *
 * Version 5 (M6 follow-up 569-W): each written target carries `committedBranch`, the branch
 * `build --integrate` committed it onto (`generated`, or `codegen/<B>` under `--config-branch`), or
 * `null`, which the closed v4 written-target schema refuses.
 *
 * Version 6 (M7 task 628-W): the `adopt` document gains `push` and `rollback`, what `--push` and
 * `--rollback` changed on the remote, which the closed v5 adopt schema refuses.
 *
 * Version 7 (M18 task 1311): a diagnostic may carry `detail` (F4), the owner, phase and evidence its
 * message leaves out, which the closed v6 diagnostic schema refuses.
 *
 * Version 8 (M19 tasks 1522, 1523; design appendix §9): the `build`, `lint` and `init` result gains
 * `import` (what `init` imported, `null` otherwise) and `existingConfig` (the config `init` found
 * already set up, `null` otherwise), and the `migrate` result gains `import` (the
 * planned or applied import, `null` when there is no source), which the closed v7 schemas refuse.
 * One bump for both commands.
 *
 * Version 9 (F46, the owner's rulings D277 and D279): the `adopt` document's `drift` gains
 * `acceptedItems`, the accepted differences of the public surface by kind, which the closed v8 adopt
 * schema refuses.
 */
export const cliResultSchemaVersion = 9;
