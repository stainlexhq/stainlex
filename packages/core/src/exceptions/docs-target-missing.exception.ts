import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when `stainlex docs` runs with a config that has no docs target to build (M20 task 1555).
 *
 * @remarks
 * Exit `2`, invalid usage, before anything is written.
 */
export class DocsTargetMissingException extends DomainException {
  readonly code = 'docsTargetMissing';

  readonly exitCode = 2;

  /**
   * @param reason - why there is none, ending without a full stop.
   */
  constructor(reason: string) {
    super(
      `There is no docs site to serve: ${reason}. Under \`targets\` in the config, have this line, and run \`stainlex docs\` again:\n  docs: {}`,
    );
  }
}
