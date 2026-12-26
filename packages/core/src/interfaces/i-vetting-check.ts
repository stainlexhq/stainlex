import type { IToolCommand } from '@stainlex/writer-kit';

import type { ICheckEnvironment } from './i-check-environment.js';

/**
 * The type check `--integrate` vets a merged tree with: the command, and for pyright the
 * environment that gives it the pinned pyright and the Python it resolves packages through.
 */
export interface IVettingCheck {
  /** The command, as the target declares it. */
  readonly command: IToolCommand;
  /** The pinned pyright and the interpreter, for a `pyright` command; absent for any other. */
  readonly checkEnvironment?: ICheckEnvironment;
  /** Whether it runs in the tree; a writer's lint step runs beside its check-only configs instead. */
  readonly isRunInTree: boolean;
}
