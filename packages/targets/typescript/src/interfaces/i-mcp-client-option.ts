/** One client option in the generated MCP server's settings: `ClientOption` of `src/caller.ts` (M9 task 751). */
export interface IMcpClientOption {
  /** The option, as the SDK spells it. */
  readonly name: string;
  /** The environment variable it is read from, or `null`. */
  readonly variable: string | null;
  /** The header an HTTP caller gives it in, or `null` for an option that is no part of a scheme's credential. */
  readonly callerHeader: string | null;
  /** The header its value is sent to the API in, or `null`. */
  readonly sentHeader: string | null;
  /** Whether it may hold a credential, or shares its variable with an option that may. */
  readonly isCredential: boolean;
  /** Whether the client needs it. */
  readonly isRequired: boolean;
  /** What a caller's value for its variable does: it counts, refuses the request, or has no effect. */
  readonly callerVariable: 'taken' | 'refused' | 'dropped';
}
