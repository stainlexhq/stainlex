import type { ISdkModel } from '@stainlex/sdk-model';

import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { ITargetCheckCommand } from '../interfaces/i-target-check-command.js';
import type { ITargetInspection } from '../interfaces/i-target-inspection.js';
import type { IProjectCheck } from './project-check.port.js';
import type { ITargetWriterContext } from '../interfaces/i-target-writer-context.js';
import type { TargetReleaseState } from '../enums/target-release-state.enum.js';

/**
 * Turns the SDK model into the files of one target: a language SDK, or a target with no language
 * profile such as M20's docs site and OpenAPI document.
 *
 * @remarks
 * The SDK model is the writer's only input: a writer never reads the spec or `stainless.yml`, which
 * keeps the meaning of the config in one place. A writer returns its files in memory and does not
 * touch the disk, so the caller can format, check and then commit them atomically.
 *
 * A language SDK's writer is an `ISdkTargetWriter`, which adds the language members core's README,
 * `api.md`, reserved-name and README-check paths read; core tells the two apart with
 * `isSdkTargetWriter` (M8 task 734, M20 S0).
 */
export interface ITargetWriter {
  /** The target name this writer answers to, e.g. `typescript`. Unique across registered writers. */
  readonly target: string;
  /**
   * Whether the target is shipped or in preview (ruling ON-22): only a shipped target is built by
   * `build`, `lint` and `watch`; a preview one is built only for its own conformance run.
   */
  readonly releaseState: TargetReleaseState;
  /**
   * Lists the commands that lint and test this target's output, run by the check runner in order.
   *
   * @param model - the SDK model the output was written from, because what there is to check can depend on it.
   * @returns the commands; none for a target with a `projectCheck` or nothing to check.
   */
  resolveCheckCommands(model: ISdkModel): readonly ITargetCheckCommand[];
  /**
   * The check of a target that is part of the user's own project, whose commands depend on it (M20 task
   * 1553). It replaces `resolveCheckCommands`. Absent for every other target.
   */
  readonly projectCheck?: IProjectCheck;
  /**
   * The POSIX path prefixes under the output path this writer owns, or `null` when it owns the whole
   * output path, as every SDK writer does.
   *
   * @remarks
   * A writer with a list, such as M20's docs site, writes into the user's own tree (M20 D222, task
   * 1542): a build syncs only those prefixes, file by file, and refuses only what it finds under
   * them. Each prefix ends in `/`, and every file outside them must be a scaffold file
   * (`IOutputFile.scaffold`). Such a target is committed first and checked in its output path.
   */
  readonly ownedPaths: readonly string[] | null;
  /**
   * What the target's own generated scripts leave in the output path, such as a compiled program,
   * `node_modules` or a log (`scripts/build`, `scripts/bootstrap`). A build goes ahead over these, though it
   * does not write them, and removes them with the output it replaces, except the lock files, which it carries
   * over (R90). Each pattern names no more than its script writes, because what it names is deleted. Absent for a target whose scripts leave
   * nothing, or that has none.
   *
   * @param model - the SDK model the scripts are written from.
   * @returns the patterns, in the form `isScriptOutput` reads.
   */
  listScriptOutputs?(model: ISdkModel): readonly string[];
  /**
   * Whether this writer reads the SDKJSON document (`ITargetWriterContext.sdkJson`, M8 task 720) for
   * this model, so core builds it only when a selected writer needs it.
   *
   * @param model - the SDK model about to be written.
   * @returns `true` when `write` reads SDKJSON for this model.
   */
  isSdkJsonNeeded(model: ISdkModel): boolean;
  /**
   * Inspects the SDK model in one pass: the shapes this writer cannot write yet, and the Warnings
   * it raises about what it writes. Core reports both at the SDK-model stage, in `lint` and `build`
   * alike, and does not build a target with any shape (design §3C); a warning never stops it.
   *
   * @param model - the SDK model.
   * @returns the shapes and the warnings.
   */
  inspect(model: ISdkModel): ITargetInspection;
  /**
   * Produces the SDK's files.
   *
   * @param model - the SDK model to render.
   * @param context - generator-level values the model does not carry.
   * @returns every file of the SDK, its package manifest and build files included. Order is
   *   irrelevant, because the output file writer sorts by path.
   * @remarks
   * Called only for a model with no unwritable shape. A writer may still guard against one with
   * `UnwritableSdkModelException`; reaching that guard means its finder missed the shape.
   */
  write(model: ISdkModel, context: ITargetWriterContext): Promise<readonly IOutputFile[]>;
}
