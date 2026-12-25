/** One value a user gives the MCP server when installing it, through an environment variable. */
export interface IMcpServerSetting {
  /** The variable the server reads it from. */
  environmentVariable: string;
  /** The option's name in the config, such as `org_id`. */
  name: string;
  /** What it is, or `null`. */
  description: string | null;
  /** Whether it is part of a credential, which an installer masks. */
  isCredential: boolean;
  /** Whether the server's API client cannot be created without it. */
  isRequired: boolean;
}
