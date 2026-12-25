import type { ICliCommandEntry } from './i-cli-command-entry.js';

/**
 * Every command of a generated CLI, as the CLI conformance driver reads it (M8 design appendix 1 §E).
 *
 * @remarks
 * The CLI driver writes it as `cli-command-map.json` from its own `files(model)` into its driver
 * directory, never into customer output (D177, M10 817).
 */
export interface ICliCommandMap {
  /** The built binary's name. */
  binaryName: string;
  /** One entry per command, in the model's method order. */
  commands: ICliCommandEntry[];
}
