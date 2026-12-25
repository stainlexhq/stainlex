import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when applying a foreign import (Fern, Speakeasy, Mintlify) would write over the
 * `stainlex.yml` already there (M19 design §3.2, §4.5).
 *
 * @remarks
 * Exit `2`, invalid usage (F42): nothing has been changed. `migrate --from <source>` without
 * `--write` previews what the source maps to beside the existing config; stainlex never replaces
 * it with an import.
 */
export class ImportOverwritesConfigException extends DomainException {
  readonly code = 'importOverwritesConfig';

  readonly exitCode = 2;

  /**
   * @param source - the source being imported.
   * @param configPath - the existing config, as a POSIX path.
   */
  constructor(
    readonly source: string,
    readonly configPath: string,
  ) {
    super(
      `${configPath} is already the config, and stainlex never writes a ${source} import over it. Run migrate --from ${source} without --write to preview what it maps to, and copy what you want into ${configPath} by hand.`,
      [configPath],
    );
  }
}
