/** One value the user is asked for when installing the bundle (MCPB manifest 0.3, `user_config`). */
export interface IMcpbUserConfigField {
  /** `string` for a setting, `file` for the Deno path. */
  type: 'string' | 'file';
  /** What the installer labels the field. */
  title: string;
  /** Help text shown under the field. */
  description: string;
  /** Whether the installer refuses to continue without a value. */
  required: boolean;
  /** What the host passes when the user leaves the field empty. */
  default?: string;
  /** Whether the installer masks the value and stores it securely. */
  sensitive: boolean;
}

/** How the host starts the bundled server (MCPB manifest 0.3, `server.mcp_config`). */
export interface IMcpbServerConfig {
  /** The program that runs the entry point. */
  command: string;
  /** Its arguments. */
  args: readonly string[];
  /** The environment the server starts with, each value a `${user_config.<key>}` reference. */
  env: Readonly<Record<string, string>>;
}

/** Who publishes the bundle (MCPB manifest 0.3, `author`). */
export interface IMcpbAuthor {
  /** The publisher's name, the one field the specification requires. */
  name: string;
}

/** How the bundle's server runs (MCPB manifest 0.3, `server`). */
export interface IMcpbServer {
  /** The runtime the host provides; the bundle's server is Node. */
  type: 'node';
  /** The file the host runs, relative to the bundle's root. */
  entry_point: string;
  /** The command, arguments and environment it starts with. */
  mcp_config: IMcpbServerConfig;
}

/** The `manifest.json` of the MCPB bundle (MCPB manifest 0.3). */
export interface IMcpbManifest {
  /** The specification version the file follows. */
  manifest_version: '0.3';
  /** The server's name, which also names the bundle file. */
  name: string;
  /** The server's version. */
  version: string;
  /** What the server is for. */
  description: string;
  /** Who publishes it. */
  author: IMcpbAuthor;
  /** How it runs. */
  server: IMcpbServer;
  /** What the user is asked for, by environment-variable name. */
  user_config: Readonly<Record<string, IMcpbUserConfigField>>;
}
