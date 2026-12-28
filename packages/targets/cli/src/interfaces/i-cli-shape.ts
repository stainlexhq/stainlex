import type { CliShapeKind } from '../enums/cli-shape-kind.enum.js';

/**
 * One thing the CLI's shape finder has to say about the SDK model (F30, M10 task 793).
 */
export interface ICliShape {
  /** What it is, which decides its diagnostic code and severity. */
  kind: CliShapeKind;
  /** The config key it is about, for example `resources.sessions.methods.refresh`. */
  configPath: string;
  /**
   * The spec node it comes from, only for a method no config key declares (`x-stainless-method`);
   * else `null`, and it is located at {@link configPath}.
   */
  specPointer: string | null;
  /** The user's sentence, with what to do next, and no owner or evidence. */
  description: string;
  /** The maintainer's text: the owner, the reason with its evidence, and the config paths (H-9). */
  detail: string;
}
