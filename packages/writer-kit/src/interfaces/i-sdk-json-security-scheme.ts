import type { SdkJsonSecuritySchemeType } from '../enums/sdk-json-security-scheme-type.enum.js';

/**
 * One security scheme the client supplies credentials for (`security_schemes[]`, F11, F45, E-18).
 */
export interface ISdkJsonSecurityScheme {
  /** How the credential is attached. */
  type: SdkJsonSecuritySchemeType;
  /** The scheme's name in `components.securitySchemes`. */
  name: string;
  /** The name in title words, for a heading (UNCONFIRMED: Stainless's wording). */
  title: string;
  /** For an API key, the header, query parameter or cookie it is sent in; otherwise `null`. */
  header: string | null;
  /** An example value; `null`, as the SDK model carries none. */
  example: string | null;
}
