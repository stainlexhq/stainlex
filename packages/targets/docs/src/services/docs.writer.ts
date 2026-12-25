import {
  type IOutputFile,
  type ITargetCheckCommand,
  type ITargetInspection,
  type ITargetWriter,
  TargetReleaseState,
} from '@stainlex/writer-kit';

import { docsOwnedPaths, docsTarget } from '../constants/docs-target.constant.js';

/**
 * The docs site's target writer (F45, M20 task 1546): a target with no language profile, which owns
 * `src/stainlex/` of the user's Astro project and writes the rest once, as scaffold files (D222).
 *
 * @remarks
 * - Preview until the proof (task 1568), so `build`, `lint` and `watch` do not build it yet
 *   (ruling ON-22).
 * - It reads every enabled language's snippets and declarations from SDKJSON, never another target
 *   (D221), so it always asks core for SDKJSON.
 * - Its files (`sdk.json`, the runtime, the scaffold) come with task 1552, and its check commands
 *   with task 1553; until then it writes nothing and checks nothing.
 */
export class DocsWriter implements ITargetWriter {
  /** {@inheritDoc ITargetWriter.target} */
  readonly target = docsTarget;

  /** {@inheritDoc ITargetWriter.releaseState} */
  readonly releaseState = TargetReleaseState.preview;

  /** {@inheritDoc ITargetWriter.checkCommands} None until task 1553. */
  readonly checkCommands: readonly ITargetCheckCommand[] = [];

  /** {@inheritDoc ITargetWriter.ownedPaths} Only `src/stainlex/`: the rest of the site is the user's. */
  readonly ownedPaths: readonly string[] = docsOwnedPaths;

  /**
   * {@inheritDoc ITargetWriter.isSdkJsonNeeded}
   *
   * @returns always `true`: every page is rendered from SDKJSON.
   */
  isSdkJsonNeeded(): boolean {
    return true;
  }

  /**
   * {@inheritDoc ITargetWriter.inspect}
   *
   * @returns no shape and no warning: the site renders every model the SDK targets accept, and its
   *   reduced forms are refusal registry rows, not shapes.
   */
  inspect(): ITargetInspection {
    return { shapes: [], warnings: [] };
  }

  /**
   * {@inheritDoc ITargetWriter.write}
   *
   * @returns no files yet: task 1552 writes `sdk.json`, the runtime and the scaffold.
   */
  write(): Promise<readonly IOutputFile[]> {
    return Promise.resolve([]);
  }
}
