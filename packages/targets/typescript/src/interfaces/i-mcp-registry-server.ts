/** One environment variable of a package in the MCP Registry's `server.json`. */
export interface IMcpRegistryVariable {
  /** Its name. */
  name: string;
  /** What it holds. */
  description?: string;
  /** Whether the server cannot do without it. */
  isRequired: boolean;
  /** Whether a client must hide its value. */
  isSecret: boolean;
}

/** One package in `server.json`: here, always the npm package over stdio. */
export interface IMcpRegistryPackage {
  /** The kind of registry it is in. */
  registryType: 'npm';
  /** That registry. */
  registryBaseUrl: string;
  /** Its name there. */
  identifier: string;
  /** Its version there. */
  version: string;
  /** How a client talks to it. */
  transport: IMcpRegistryTransport;
  /** What it reads from its environment. */
  environmentVariables: readonly IMcpRegistryVariable[];
}

/** How a client talks to a package. */
export interface IMcpRegistryTransport {
  /** Over the input and output of the process. */
  type: 'stdio';
}

/** Where the source of a server is. */
export interface IMcpRegistryRepository {
  /** Its address. */
  url: string;
  /** The service that hosts it. */
  source: 'github';
  /** The server's folder in it. */
  subfolder: string;
}

/** The official MCP Registry's `server.json`, with the fields the generated server sets (F31, D199, M9 task 774). */
export interface IMcpRegistryServer {
  /** The schema it follows. */
  $schema: string;
  /** Its name in the Registry, `io.github.<owner>/<repository>`. */
  name: string;
  /** What the server does. */
  description: string;
  /** Where its source is. */
  repository: IMcpRegistryRepository;
  /** Its version. */
  version: string;
  /** The packages that hold it. */
  packages: readonly IMcpRegistryPackage[];
}
