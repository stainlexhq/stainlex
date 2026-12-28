/**
 * The Docker image published for the MCP server, from `mcp_server.publish.docker` (F31, F39): a
 * sibling of `IRegistryPublishingModel` for an image registry.
 */
export interface IMcpDockerPublishingModel {
  /**
   * The image name: the string form, or `image_name` of the object form. `null` when the config asks for an image
   * without naming it, which the TypeScript target refuses (M9 task 758).
   */
  imageName: string | null;
  /** The registry pushed to: `registry`, default `docker.io` ([SCH]). */
  registry: string;
  /** The GitHub environment the Docker workflow runs in, or `null`. */
  releaseEnvironment: string | null;
}
