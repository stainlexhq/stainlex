/**
 * One scheme a method's security asks for (`resources.*.methods.*.security[]`, F11, F45, U-7).
 */
export interface ISdkJsonSecurityRequirement {
  /** The scheme's name, as `ISdkJsonSecurityScheme.name`. */
  scheme: string;
  /** The scopes the requirement lists, in the order written; empty for a non-OAuth 2 scheme. */
  scopes: readonly string[];
}
