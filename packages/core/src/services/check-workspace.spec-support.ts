import { CheckWorkspaceService } from './check-workspace.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { ToolchainService } from './toolchain.service.js';

/** The workspace check of a spec whose targets have no such package, so it runs nothing. */
export function createUnusedCheckWorkspaceService(): CheckWorkspaceService {
  const envService = new EnvService();
  return new CheckWorkspaceService({
    checkCommandRunnerService: {
      runStepCommand: () => Promise.reject(new Error('no workspace command in this spec')),
    },
    processRunner: new ChildProcessService(envService, 1_000),
    toolchainService: new ToolchainService(envService),
    cacheDirectory: envService.resolveCacheDirectory(),
    timeoutMs: 1_000,
  });
}
