/** One entry of the generated MCP server's `sdkMethods` table: its `SdkMethod` (`methods-resolver.ts`, F31). */
export interface IMcpSdkMethod {
  /** How submitted code calls it: `client.users.messages.list`. */
  callName: string;
  /** Its dotted name: `users.messages.list`. */
  name: string;
  /** Its HTTP method, in lower case. */
  httpMethod: string;
  /** Its path template. */
  httpPath: string;
}
