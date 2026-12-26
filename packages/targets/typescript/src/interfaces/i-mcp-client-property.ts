/** One field of the page on which a user signs in to the generated Worker: `ClientProperty` of its `src/types.ts`. */
export interface IMcpClientProperty {
  /** The option it fills, as the SDK spells it. */
  readonly key: string;
  /** What the page calls it. */
  readonly label: string;
  /** What the API's owner says of it, or `null`. */
  readonly description: string | null;
  /** `password` for a secret, `string` for a name. */
  readonly type: 'string' | 'password';
  /** Whether the client needs it. */
  readonly isRequired: boolean;
}
