import { dirname, resolve } from 'node:path';

import {
  ConfigDiscoveryStep,
  type ITargetOutputPath,
  type IWorkspaceFile,
  toPosixPath,
  type WorkspaceDiscoveryService,
} from '@stainlex/config';
import type { IImportPlan } from '@stainlex/migrate';

import type { IPlannedProject } from '../interfaces/i-planned-project.js';

/**
 * Describes the project an import would leave, without writing it, so `migrate` can lint it and give
 * the verdict `init` would (M19 design §3.2).
 */
export class PlannedProjectService {
  /**
   * @param workspaceDiscoveryService - finds the spec when no workspace file names one.
   */
  constructor(private readonly workspaceDiscoveryService: WorkspaceDiscoveryService) {}

  /**
   * Builds the project.
   *
   * @param plan - the import's plan.
   * @param startDirectory - the start directory, absolute.
   * @param specPaths - the `--spec` paths, absolute; they replace the workspace file's.
   * @returns the project, or `null` when the plan writes no config, so there is nothing to lint.
   */
  build(
    plan: IImportPlan,
    startDirectory: string,
    specPaths: readonly string[],
  ): IPlannedProject | null {
    if (plan.configText === null) {
      return null;
    }
    const { workspaceFile: text, workspaceFilePath: path } = plan;
    // The importer wrote this text from an `IWorkspaceFile`.
    const file = text === null ? {} : (JSON.parse(text) as IWorkspaceFile);
    const workspaceDirectory = path === null ? startDirectory : dirname(path);
    const resolvePath = (relativePath: string): string =>
      toPosixPath(resolve(workspaceDirectory, relativePath));
    return {
      configText: plan.configText,
      workspace: {
        rootDirectory: toPosixPath(startDirectory),
        workspaceFilePath: text === null || path === null ? null : toPosixPath(path),
        projectName: null,
        specPaths: this.resolveSpecPaths(
          startDirectory,
          specPaths,
          file.openapi_spec === undefined ? null : resolvePath(file.openapi_spec),
        ),
        configPath: toPosixPath(plan.configPath),
        discoveryStep: ConfigDiscoveryStep.workspaceStainlessConfig,
        targetOutputPaths: this.listOutputPaths(file, resolvePath),
        generatorVersion: null,
        generatorVersionLocation: null,
      },
    };
  }

  /** Where each target the workspace file lists is written. */
  private listOutputPaths(
    file: IWorkspaceFile,
    resolvePath: (relativePath: string) => string,
  ): readonly ITargetOutputPath[] {
    return Object.entries(file.targets ?? {}).flatMap(([target, { output_path: outputPath }]) =>
      outputPath === undefined ? [] : [{ target, outputPath: resolvePath(outputPath) }],
    );
  }

  /** The specs a run would read: `--spec`, else the workspace file's, else the fallback. */
  private resolveSpecPaths(
    startDirectory: string,
    specPaths: readonly string[],
    workspaceSpecPath: string | null,
  ): readonly string[] {
    if (specPaths.length > 0) {
      return specPaths;
    }
    const specPath =
      workspaceSpecPath ?? this.workspaceDiscoveryService.findFallbackSpecPath(startDirectory);
    return specPath === null ? [] : [specPath];
  }
}
