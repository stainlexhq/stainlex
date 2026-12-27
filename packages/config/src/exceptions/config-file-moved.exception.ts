import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when a run names a Stainless config that is gone, and the stainlex file it was moved to is
 * there: a CI step or a workspace file that still has the old name after `stainlex init`.
 *
 * @remarks
 * Exit `2`, invalid usage, as for a named config that does not exist. It is its own exception, not
 * `ConfigFileNotFoundException`, because that one's advice is to run `init`, which has nothing to do
 * in a project that has moved.
 */
export class ConfigFileMovedException extends DomainException {
  readonly code = 'configFileMoved';

  readonly exitCode = 2;

  /**
   * @param namedConfig - the Stainless config, as the user wrote it.
   * @param movedConfig - the stainlex file, written the same way.
   * @param fix - what to change, as a sentence.
   */
  constructor(
    readonly namedConfig: string,
    readonly movedConfig: string,
    fix: string,
  ) {
    super(`${namedConfig} is now ${movedConfig}. ${fix}`);
  }
}
