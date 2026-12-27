import { NodeFileSystem } from '@stainlex/writer-kit';

import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { ProjectCheckService } from './project-check.service.js';
import { ToolchainService } from './toolchain.service.js';

/** The project check of a spec whose targets have none, so it is never asked to run. */
export function createUnusedProjectCheckService(): ProjectCheckService {
  const envService = new EnvService();
  return new ProjectCheckService({
    processRunner: new ChildProcessService(envService, 1_000),
    toolchain: new ToolchainService(envService),
    fileSystem: new NodeFileSystem(),
    clock: { now: () => new Date(0) },
    timeoutMs: 1_000,
  });
}
