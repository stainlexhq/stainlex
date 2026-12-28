import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `build --target <t>` names a target the build cannot build: one the config's
 * `targets` does not list, one it lists with `skip: true`, or one stainlex has no writer for, which
 * the build would pass over without writing anything (D110). `init --target <t>` raises it too, for a
 * name with no writer (F9, H-23).
 *
 * @remarks
 * Exit `2`, invalid usage: the selection is wrong, not the inputs. It is raised once the config is
 * read and before any target is built or committed, so nothing is written. Stainlex's own rule,
 * UNCONFIRMED: Stainless documents no local target selection.
 */
export class TargetSelectionInvalidException extends DomainException {
  readonly code = 'targetSelectionInvalid';

  readonly exitCode = 2;

  /**
   * @param target - the target named, as given, for example `kotlin`.
   * @param reason - why it cannot be built, worded for the user and ending without a full stop.
   * @param buildableTargets - the targets `--target` can name in this run, in the config's order.
   */
  constructor(
    readonly target: string,
    readonly reason: string,
    buildableTargets: readonly string[],
  ) {
    super(
      `The ${target} target cannot be built: ${reason}. --target can name: ${buildableTargets.length === 0 ? 'none' : buildableTargets.join(', ')}.`,
    );
  }
}
