import type { IClientOptionModel } from '@stainlex/sdk-model';

/** The parts of a name that say an option is a credential, whatever else the config says of it. */
const credentialNamePattern = /key|token|secret|passw|credential|auth|signature|private/iu;

/**
 * Tells whether a client option may hold a credential. When in doubt it does.
 *
 * @param option - the client option.
 * @returns `true` when it belongs to a security scheme, when its name, its variable or what it is sent as says so, or
 *   when nothing says what it is for: neither sent with requests nor part of the base URL, as a webhook secret is.
 */
export function isCredentialOption(option: IClientOptionModel): boolean {
  const { name, environmentVariable, securitySchemeName, serverVariable, transport } = option;
  return (
    securitySchemeName !== null ||
    (transport === null && serverVariable === null) ||
    [name, environmentVariable ?? '', transport?.name ?? ''].some((text) =>
      credentialNamePattern.test(text),
    )
  );
}
