import type { ISignInLink } from '@stainlex/core';

/**
 * The `--format json` document of `stainlex status sign-in-link` (F50, design part 2 §9.5).
 */
export interface IStatusSignInLinkJsonReport extends Pick<ISignInLink, 'address' | 'role'> {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** When the link stops working, in ISO 8601 and UTC. */
  expiresAt: string;
}
