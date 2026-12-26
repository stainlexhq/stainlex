/** The two client options of a basic security scheme, as the SDK spells them (M9 task 751). */
export interface IMcpBasicOptions {
  /** The option that holds the user name. */
  readonly username: string;
  /** The option that holds the password. */
  readonly password: string;
}
