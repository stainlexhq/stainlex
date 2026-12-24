import type { IToolCommand } from '@stainlex/writer-kit';

import type { ISurfaceReader } from '../ports/surface-reader.port.js';
import type { ICheckEnvironment } from './i-check-environment.js';
import type { IBaselineCommandScopeResolver } from './i-baseline-command-scope-resolver.js';
import type { IScratchConfigBuilder } from './i-scratch-config-builder.js';

/**
 * One target's baseline compile check, whatever supplies the baseline tests: its tests against a new
 * build's output.
 */
export interface IBaselineCheckRequest {
  /** The target the diagnostics name. */
  readonly target: string;
  /** The target's reader, which says where its tests are and how to read the check's failures. */
  readonly reader: ISurfaceReader;
  /** The new build's output: the SDK the baseline tests are checked against. It is copied, never changed. */
  readonly newOutputDirectory: string;
  /**
   * Builds the check-only configs the commands run with, or `null` to run them over the scratch
   * directory itself. A generated TypeScript SDK needs them: its `node_modules` is not copied, so its
   * `tsconfig.json` alone finds neither the Node nor the test runner types.
   */
  readonly buildConfigFiles: IScratchConfigBuilder | null;
  /**
   * Builds the check-only configs the same commands run with over the baseline's own tree, from the
   * baseline's model, or `null` to run them over that scratch directory itself. Read only when the new
   * output fails a test, to drop the failures the baseline has too: configs built from the new
   * model would name the new package, so a renamed package would fail both trees alike and hide the
   * break. A caller that compares against the baseline itself (`listTestFailures`) passes `null`.
   */
  readonly baseConfigFiles: IScratchConfigBuilder | null;
  /** The target's type-check commands (F20), run in order over the new output with the tests laid over it. */
  readonly checkCommands: readonly IToolCommand[];
  /**
   * Points the commands at the scratch tree's own SDK and interpreter (Python's pyright needs the
   * tree's import root and the seeded venv's interpreter, not the `python` on `PATH`); omitted, the
   * commands run as declared.
   */
  readonly commandScope?: IBaselineCommandScopeResolver;
  /**
   * The Python check environment the commands run on: its pinned pyright, given `--pythonpath` with its
   * interpreter, and its interpreter for a `python` command, never a tool on `PATH`; also the one the
   * test dependencies are imported in. Omitted for a target that needs none.
   */
  readonly checkEnvironment?: ICheckEnvironment;
}
