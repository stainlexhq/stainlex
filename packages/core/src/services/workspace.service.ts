import type { IConfigModule, IWorkspaceInitRequest } from '@stainlex/config';
import { DomainException, type IDiagnosticsModule } from '@stainlex/diagnostics';

import type { IBuildRequest } from '../interfaces/i-build-request.js';
import type { IRelativeWorkspace } from '../interfaces/i-relative-workspace.js';
import type { IWorkspaceStatus } from '../interfaces/i-workspace-status.js';
import type { WorkspaceRelativePathService } from './workspace-relative-path.service.js';

/**
 * Creates and describes the workspace file, for `workspace init` and `workspace status` (F2, F42).
 *
 * @remarks
 * Both report the workspace with every path relative to its root and POSIX-separated (ruling
 * T2a). A deliberate failure is thrown with the paths in its message made relative to the start
 * directory, as every failure before discovery has found the root is.
 */
export class WorkspaceService {
  /**
   * @param configModule - discovery and the workspace file writer.
   * @param diagnosticsModule - the collector discovery records its findings in.
   * @param workspaceRelativePathService - makes the reported paths relative.
   */
  constructor(
    private readonly configModule: IConfigModule,
    private readonly diagnosticsModule: IDiagnosticsModule,
    private readonly workspaceRelativePathService: WorkspaceRelativePathService,
  ) {}

  /**
   * Writes `.stainlex/workspace.json` in the request's directory.
   *
   * @param request - the directory, and the spec, config and output paths to name.
   * @returns the workspace the written file describes.
   * @throws DomainException for a refusal: the file exists, more than one spec, a named spec or
   *   config that does not exist, no config, an overlapping output path, or a refused write.
   */
  initWorkspace(request: IWorkspaceInitRequest): IRelativeWorkspace {
    try {
      const workspace = this.configModule.workspaceFileWriterService.write(request);
      return this.workspaceRelativePathService.toRelativeWorkspace(workspace);
    } catch (error) {
      this.relativizeFailure(error, request.directory);
      throw error;
    }
  }

  /**
   * Discovers the workspace a run from the request's directory would use, with what discovery
   * found to say about it (ruling M66).
   *
   * @param request - where stainlex was run, and the `--config` and `--spec` overrides.
   * @returns the discovered workspace and discovery's findings, all paths relative to its root.
   * @throws DomainException when discovery fails: no config, an overlapping output path, or a
   *   workspace file that cannot be read (a `PipelineStoppedException` carrying the Fatal).
   */
  describeWorkspace(request: IBuildRequest): IWorkspaceStatus {
    const collector = this.diagnosticsModule.createCollector();
    try {
      const workspace = this.configModule.workspaceDiscoveryService.discover(request, collector);
      const scope = this.workspaceRelativePathService.createWorkspaceScope(workspace);
      return {
        workspace: this.workspaceRelativePathService.toRelativeWorkspace(workspace),
        rootDirectory: workspace.rootDirectory,
        diagnostics: this.workspaceRelativePathService.toRelativeDiagnostics(
          collector.list(),
          scope,
        ),
      };
    } catch (error) {
      this.relativizeFailure(error, request.startDirectory);
      throw error;
    }
  }

  /**
   * Rewrites a deliberate failure's paths relative to the start directory, in place; anything
   * else is left alone.
   */
  private relativizeFailure(error: unknown, startDirectory: string): void {
    if (error instanceof DomainException) {
      this.workspaceRelativePathService.applyRelativePaths(
        error,
        this.workspaceRelativePathService.createStartScope(startDirectory),
      );
    }
  }
}
