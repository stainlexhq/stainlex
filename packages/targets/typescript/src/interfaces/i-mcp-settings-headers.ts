/** The names of the two settings headers of the generated MCP server's HTTP transport (M9 task 751). */
export interface IMcpSettingsHeaders {
  /** Holds a JSON object of the API client's environment variables. */
  readonly environment: string;
  /** Holds a JSON object of the permissions the caller limits itself to. */
  readonly permissions: string;
}
