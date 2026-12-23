import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised by a conformance driver whose seed files are absent, which is the case for the installed
 * npm package: the Python and Go seeds point at repository caches the package does not carry.
 *
 * @remarks
 * Exit `2`, invalid usage: nothing was built, and running from a source checkout is the fix. It
 * lives in writer-kit, beside `TargetConfigurationException`, because a target package may not
 * import `@stainlex/diagnostics`.
 */
export class ConformanceSeedMissingException extends DomainException {
  readonly code = 'conformanceSeedMissing';

  readonly exitCode = 2;

  /**
   * @param targetLabel - the target's name as a person writes it, for example `Python`.
   */
  constructor(readonly targetLabel: string) {
    super(
      `${targetLabel} conformance runs from a stainlex source checkout, not from the installed package. See docs/cli/commands/conformance.md.`,
    );
  }
}
