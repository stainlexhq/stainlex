import type { ISpecDocument } from '@stainlex/openapi';

/**
 * What `ImportSpecGuessService` guesses a config for.
 */
export interface IImportSpecGuessRequest {
  /** The loaded spec. */
  spec: ISpecDocument;
  /** The `organization.name` to write, or `null` to take the spec's `info.title`. */
  organizationName: string | null;
  /** The targets the config enables, by name. */
  targets: readonly string[];
}
