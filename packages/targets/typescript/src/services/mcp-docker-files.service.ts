import type { IOutputFile } from '@stainlex/writer-kit';

import { buildDockerTagsScript } from '../constants/docker-tags-script.constant.js';
import {
  buildMcpDockerfile,
  buildMcpDockerWorkflow,
  dockerTagsScriptPath,
  mcpDockerfilePath,
  mcpDockerIgnore,
} from '../constants/mcp-docker-files.constant.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';

/**
 * Writes what publishes the generated MCP server as a Docker image, when `mcp_server.publish.docker` names one (F31, F39,
 * M9 task 758): the server's `Dockerfile`, and at the SDK's root `.dockerignore`, `bin/docker-tags` and the workflow.
 *
 * @remarks
 * No text of the config is in a shell command: the registry, the image and the environment are JSON strings in the
 * script and in the workflow. The files are stainlex's own, written from the public documentation of Docker, GitHub
 * Actions and the OCI distribution specification.
 */
export class McpDockerFilesService implements IMcpServerFileBuilder {
  /** {@inheritDoc IMcpServerFileBuilder.buildFiles} */
  buildFiles({ mcpServer, model }: IMcpServerFileRequest): Promise<readonly IOutputFile[]> {
    const { docker, isCodeToolEnabled } = mcpServer;
    const imageName = docker?.imageName ?? null;
    if (docker === null || imageName === null) {
      return Promise.resolve([]);
    }
    return Promise.resolve([
      {
        path: mcpDockerfilePath,
        content: buildMcpDockerfile(model.client.packageManager, isCodeToolEnabled),
      },
      { path: '.dockerignore', content: mcpDockerIgnore },
      {
        path: dockerTagsScriptPath,
        content: buildDockerTagsScript({ registry: docker.registry, imageName }),
      },
      { path: '.github/workflows/docker-mcp.yml', content: buildMcpDockerWorkflow(docker) },
    ]);
  }
}
