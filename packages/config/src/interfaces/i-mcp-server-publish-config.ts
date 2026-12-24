import type { IMcpDockerPublishConfig } from './i-mcp-docker-publish-config.js';
import type { ISharedPublishConfig } from './i-shared-publish-config.js';

/**
 * `targets.typescript.options.mcp_server.publish` (F31, F39): the keys every target's `publish`
 * accepts, plus Docker image publishing.
 */
export interface IMcpServerPublishConfig extends ISharedPublishConfig {
  /**
   * Docker image publishing: `false` turns it off, a string is the image name, and the object form
   * names the image, the registry and the release environment (`docs/mcp/docker`).
   */
  readonly docker?: boolean | string | IMcpDockerPublishConfig;
}
