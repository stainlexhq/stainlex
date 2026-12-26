/** The sign-in at the API's own authorization server: `AuthorizationFlow` of the Worker's `src/types.ts`. */
export interface IMcpWorkerAuthorizationFlow {
  /** The authorization endpoint. */
  readonly authorizationUrl: string;
  /** The token endpoint. */
  readonly tokenUrl: string;
  /** The scopes that are asked for, in config order. */
  readonly scopes: readonly string[];
  /** The client option that takes the token, as the SDK spells it. */
  readonly option: string;
}
