import type { ISdkModel } from '@stainlex/sdk-model';
import type { ISdkTargetWriter } from '@stainlex/writer-kit';

import type { ICheckEnvironment } from './i-check-environment.js';

/**
 * One SDK writer's generated snippets to type-check against its SDK (F36, M8 task 717, M20 S6).
 */
export interface ISnippetCheckRequest {
  /** The writer whose snippets are checked: it builds the units and declares the command. */
  writer: ISdkTargetWriter;
  /** The SDK model the snippets are rendered from. */
  model: ISdkModel;
  /** The SDK directory the units are compiled against: an absolute operating-system path. */
  sdkPath: string;
  /** The check-only config directory the units and their configs are written to. */
  configDirectory: string;
  /**
   * Finds where a dependency target's output is written, for a writer whose check joins it (the
   * CLI's `go.work`, M10).
   *
   * @param target - the dependency target.
   * @returns its output directory.
   */
  resolveDependencyOutputPath(target: string): string;
  /** The target's check environment, absent when its commands need none. */
  checkEnvironment?: ICheckEnvironment;
}
