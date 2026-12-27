import type { IMcpClient } from './i-mcp-client';
import type { IMcpClientInformation } from './i-mcp-client-information';
import type { IMcpTransport } from './i-mcp-transport';
import type { IStdioServerParameters } from './i-stdio-server-parameters';

/**
 * The classes of `@modelcontextprotocol/sdk` the driver uses. It loads them at run time from what the generated
 * server installs, because this repository does not depend on that package.
 */
export interface IMcpSdk {
  /** The client. */
  Client: new (information: IMcpClientInformation) => IMcpClient;
  /** Starts a server and speaks with it over its stdin and stdout. */
  StdioClientTransport: new (parameters: IStdioServerParameters) => IMcpTransport;
  /** Speaks with a server over HTTP. */
  StreamableHTTPClientTransport: new (url: URL) => IMcpTransport;
}
