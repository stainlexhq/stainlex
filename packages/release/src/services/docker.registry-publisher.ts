import type { ISdkModel } from '@stainlex/sdk-model';
import { dockerCredentialNames, type IOutputFile } from '@stainlex/writer-kit';

import type { IDoctorCheck } from '../interfaces/i-doctor-check.js';
import type { IRegistryPublisher } from '../ports/registry-publisher.port.js';

/**
 * Has the release doctor check the login that publishes the Docker image of an MCP server (F39, M9 task 758).
 *
 * @remarks
 * It writes no file: the TypeScript target writes the image's workflow beside its `Dockerfile` (`McpDockerFilesService`).
 */
export class DockerRegistryPublisher implements IRegistryPublisher {
  /** Docker, whichever registry the image goes to. */
  readonly registry: string = 'docker';

  /** Lists no file: the target writes them. */
  listFiles(): IOutputFile[] {
    return [];
  }

  /**
   * Lists the variable and the secret the image's workflow logs in with.
   *
   * @param model - the SDK model.
   * @returns the two checks, or none without an image.
   */
  listDoctorChecks(model: ISdkModel): IDoctorCheck[] {
    const docker = model.typescriptTarget?.mcpServer?.docker ?? null;
    if (docker === null) {
      return [];
    }
    const { registry } = this;
    const { releaseEnvironment } = docker;
    return [
      {
        registry,
        variableName: dockerCredentialNames.username,
        isRepositoryVariable: true,
        releaseEnvironment,
      },
      { registry, variableName: dockerCredentialNames.token, releaseEnvironment },
    ];
  }
}
