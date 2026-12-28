import type { IYamlComment } from '@stainlex/source-positions';

import type { IInitConfig } from './i-init-config.js';

/**
 * The config `init` proposes, before it is printed, with the `# init: <rule id>` comment of every
 * guessed block (F9).
 *
 * @remarks
 * Handed out so an import (M19 design §4.2 step 3) can lay a source's mapped keys over the guess
 * and print the result through the same YAML writer, rather than through a second emitter.
 */
export interface IInitDocument {
  /** The proposed config. */
  config: IInitConfig;
  /** One rule comment per guessed block, in the order the blocks were built. */
  ruleComments: readonly IYamlComment[];
}
