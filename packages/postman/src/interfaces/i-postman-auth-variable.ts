import type { CredentialRole } from '@stainlex/sdk-model';

/**
 * One Postman variable that holds a credential (F49, design 2 §4.1, PC-8): a client option that supplies part of a
 * security scheme's credentials.
 *
 * @remarks
 * Holds names only, never a value: every environment file writes it empty and secret, and nothing reads the option's
 * default, example or environment variable.
 */
export interface IPostmanAuthVariable {
  /**
   * The name `{{key}}` reads: the option's name camelCased as the SDK spells it (`api_key` is `apiKey`); two options
   * that camelCase alike each keep the scheme's name as a suffix (`apiKeyAdmin`).
   */
  key: string;
  /** The option's snake_case name in `client_settings.opts`. */
  optionName: string;
  /** The security scheme the option supplies credentials for. */
  schemeName: string;
  /** Which part of the scheme's credentials it supplies, as the SDK model states it. */
  role: CredentialRole | null;
}
