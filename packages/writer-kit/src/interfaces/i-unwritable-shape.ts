import type { UnwritableShapeKind } from '../enums/unwritable-shape-kind.enum.js';

/**
 * One shape of the SDK model a target writer cannot write yet, found before anything is written
 * (design §3C).
 *
 * @remarks
 * Core raises one `Unsupported/NotYetWritten` Error per shape the writer does not report itself, at the
 * SDK-model stage, in `lint` and `build` alike, and does not build that target (G22, G47-I5).
 */
export interface IUnwritableShape {
  /** What kind of shape it is. */
  kind: UnwritableShapeKind;
  /**
   * The JSON pointer of the spec node it comes from, which locates the finding; `null` for a shape
   * only the config makes, such as a `custom: true` resource or a client with no environment.
   */
  specPointer: string | null;
  /**
   * The config key that makes a shape only the config makes, which locates the finding when it has
   * no spec node, for example `environments` or `resources.accounts.custom`; `null` otherwise, or
   * when no one key makes it (a file path collision, a missing package name).
   */
  configKeyPath: string | null;
  /**
   * The feature and milestone that write it, for example `F21 (M1b)`: maintainer text, which core
   * keeps out of the finding's message and puts in its `detail` (design v1 §5.2).
   */
  owner: string;
  /**
   * What it is, naming its subject, for example `method accounts.card: params sent in path`: the
   * internal reason, evidence refs included, which core puts in the finding's `detail`.
   */
  description: string;
  /**
   * The member it belongs to, as the user names it in the config, for example `pets.retrieve`;
   * absent until the target's refusal registry row gives it (task 1312), and read with
   * `userPhrase` only.
   */
  subject?: string;
  /**
   * Why it cannot be written, in the user's words, with no owner, phase or evidence ref, for example
   * `integer path parameters are not supported`; absent until the target's refusal registry row
   * gives it (task 1312). With `subject`, core words the finding's message from it.
   */
  userPhrase?: string;
  /**
   * How to change the config, in the user's words, as one sentence without its full stop. Set only on a shape that
   * stops the generated MCP server, or a part of it, and not the SDK (F31, M9 task 760): what it names is left out of the
   * server, or the server out of the SDK, with a Warning, and the SDK is written (R93).
   */
  mcpServerAdvice?: string;
  /**
   * Whether the writer raises an Error of its own for this shape, among its findings, that says what to do
   * (`CLI/GoModuleUnresolved`). The shape still blocks the target, and core raises no
   * `Unsupported/NotYetWritten` for it, which would only repeat the Error. Absent is `false`.
   */
  isReportedByWriter?: boolean;
}
