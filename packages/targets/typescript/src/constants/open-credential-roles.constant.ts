import { CredentialRole } from '@stainlex/sdk-model';

/**
 * The credentials that are names rather than secrets: hiding them in an answer would spoil its data, and a user may see
 * them while typing.
 */
export const openCredentialRoles: ReadonlySet<CredentialRole | null> = new Set([
  CredentialRole.username,
  CredentialRole.clientId,
]);
