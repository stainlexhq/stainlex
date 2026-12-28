/**
 * The object form of `targets.typescript.options.mcp_server.publish.docker` (F31, F39).
 */
export interface IMcpDockerPublishConfig {
  /** The image name, such as `myorg/my-api-mcp`; required in the object by the reference. */
  readonly image_name?: string;
  /** The registry pushed to. Absent means `docker.io` ([SCH]). */
  readonly registry?: string;
  /** The GitHub environment the Docker publish workflow runs in. */
  readonly release_environment?: string;
}
