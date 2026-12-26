/**
 * The sections of the MCP package's README, in the order `mcpReadmeSectionPlan` lists them (F31, D197).
 */
export enum McpReadmeSectionKind {
  /** The one-line install for each client. */
  install = 'install',
  /** What the server's two tools do. */
  tools = 'tools',
  /** Running the server over HTTP, with the header for each credential. */
  remote = 'remote',
  /** The Docker image's steps: a slot for M9 task 758, which writes nothing until then. */
  docker = 'docker',
  /** Where the Cloudflare Worker is, when it is generated. */
  cloudflareWorker = 'cloudflareWorker',
  /** What to check before the server is public. */
  publicDeployment = 'publicDeployment',
  /** What the method permissions do and do not protect. */
  permissions = 'permissions',
  /** The licence line. */
  license = 'license',
}
