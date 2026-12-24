import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

import {
  type IJsonObject,
  isJsonObject,
  type JsonValue,
  stainlexConfigFileName,
  stainlexDirectoryName,
  toPosixPath,
} from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import type { IStainlessWorkspacePlan } from '../interfaces/i-stainless-workspace-plan.js';
import type { IStainlessWorkspaceRequest } from '../interfaces/i-stainless-workspace-request.js';
import type { IStainlessWorkspaceSource } from '../interfaces/i-stainless-workspace-source.js';

/** The workspace file's name inside `.stainlex/` (M19 design §2.3a). */
const workspaceFileName = 'workspace.json';

/** A path with a URL scheme (`https://…`) is not a file path and is never re-based. */
const urlSchemePattern = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Plans the `.stainlex/workspace.json` of a Stainless import (M19 design appendix §5.2, C3–C5;
 * design §4.2 step 5).
 *
 * @remarks
 * - A Stainless workspace file moves to `.stainlex/workspace.json` at the project root it
 *   described. `project` is dropped (hosted-only) and reported as `Import/NotImported`;
 *   `stainless_config` keeps its name and is pointed at the imported config, added when it was
 *   absent (C5); `openapi_spec` and each `targets.*.output_path` are re-based when the file's
 *   directory changes. Every other key is kept, in the file's order.
 * - With no Stainless workspace file, a pointer is written only when discovery from the start
 *   directory would not find the config (a config in the `stainless/` folder): the discovery
 *   invariant.
 * - The text is two-space JSON with a final LF, as `workspace init` writes it (P3).
 */
export class StainlessWorkspaceRewriteService {
  /**
   * Plans the workspace file.
   *
   * @param request - the Stainless workspace file, the start directory and the config's new path.
   * @param collector - where the dropped `project` is reported.
   * @returns the file to write, or `null` when the import writes none.
   */
  planWorkspace(
    request: IStainlessWorkspaceRequest,
    collector: DiagnosticCollector,
  ): IStainlessWorkspacePlan | null {
    const { workspace } = request;
    if (workspace === null) {
      return this.planPointer(request);
    }
    const path = join(workspace.projectRoot, stainlexDirectoryName, workspaceFileName);
    const content = this.rewriteContent(workspace, dirname(path), request.configPath, collector);
    return { sourcePath: resolve(workspace.file.path), path, text: this.toText(content) };
  }

  /**
   * Plans a new pointer when discovery would not find the config.
   *
   * @param request - the start directory and the config's new path.
   * @returns the pointer, or `null` when discovery finds the config or the user must name one.
   */
  private planPointer(request: IStainlessWorkspaceRequest): IStainlessWorkspacePlan | null {
    const isFoundByDiscovery =
      request.configPath === join(request.startDirectory, stainlexConfigFileName);
    if (isFoundByDiscovery || !request.isPointerWanted) {
      return null;
    }
    const path = join(request.startDirectory, stainlexDirectoryName, workspaceFileName);
    const content: IJsonObject = {
      stainless_config: toPosixPath(relative(dirname(path), request.configPath)),
    };
    return { sourcePath: null, path, text: this.toText(content) };
  }

  /**
   * Rewrites a Stainless workspace file's keys for its new directory.
   *
   * @param workspace - the file read.
   * @param newDirectory - the directory it moves to.
   * @param configPath - the imported config.
   * @param collector - where the dropped `project` is reported.
   * @returns the new keys.
   */
  private rewriteContent(
    workspace: IStainlessWorkspaceSource,
    newDirectory: string,
    configPath: string,
    collector: DiagnosticCollector,
  ): IJsonObject {
    const oldDirectory = dirname(resolve(workspace.file.path));
    const project = workspace.content.project;
    if (project !== undefined) {
      this.reportProject(workspace, project, collector);
    }
    const kept = Object.entries(workspace.content)
      .filter(([key]) => key !== 'project')
      .map(([key, value]): [string, JsonValue] => [
        key,
        this.rebaseValue(key, value, oldDirectory, newDirectory),
      ]);
    return {
      ...Object.fromEntries(kept),
      stainless_config: toPosixPath(relative(newDirectory, configPath)),
    };
  }

  /**
   * Re-bases the path a key holds: `openapi_spec`, and the `output_path` of each target.
   *
   * @param key - the top-level key.
   * @param value - its value.
   * @param oldDirectory - the directory the paths were relative to.
   * @param newDirectory - the directory they become relative to.
   * @returns the value, re-based where it holds a path.
   */
  private rebaseValue(
    key: string,
    value: JsonValue,
    oldDirectory: string,
    newDirectory: string,
  ): JsonValue {
    if (key === 'openapi_spec' && typeof value === 'string') {
      return this.rebasePath(value, oldDirectory, newDirectory);
    }
    if (key !== 'targets' || !isJsonObject(value)) {
      return value;
    }
    return Object.fromEntries(
      Object.entries(value).map(([target, settings]): [string, JsonValue] => {
        const outputPath = isJsonObject(settings) ? settings.output_path : undefined;
        return typeof outputPath === 'string' && isJsonObject(settings)
          ? [
              target,
              { ...settings, output_path: this.rebasePath(outputPath, oldDirectory, newDirectory) },
            ]
          : [target, settings];
      }),
    );
  }

  /**
   * Re-bases one relative path; an absolute path, a URL and a path whose directory is unchanged
   * keep their spelling.
   *
   * @param path - the path as written.
   * @param oldDirectory - the directory it was relative to.
   * @param newDirectory - the directory it becomes relative to.
   * @returns the path, POSIX-separated when re-based.
   */
  private rebasePath(path: string, oldDirectory: string, newDirectory: string): string {
    const isKept = oldDirectory === newDirectory || isAbsolute(path) || urlSchemePattern.test(path);
    return isKept ? path : toPosixPath(relative(newDirectory, resolve(oldDirectory, path)));
  }

  /**
   * Reports the dropped `project` key.
   *
   * @param workspace - the file it was in.
   * @param project - its value.
   * @param collector - the import's findings.
   */
  private reportProject(
    workspace: IStainlessWorkspaceSource,
    project: JsonValue,
    collector: DiagnosticCollector,
  ): void {
    collector.add({
      code: 'Import/NotImported',
      severity: DiagnosticSeverity.note,
      message: `project (${JSON.stringify(project)}) in ${toPosixPath(relative(workspace.projectRoot, workspace.file.path))} names a Stainless cloud project, which only the hosted service read; stainlex has no projects (P8), so it is not imported.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: 'Nothing to do: stainlex builds from the files in this repository.',
    });
  }

  /**
   * Writes a workspace file's text.
   *
   * @param content - its keys.
   * @returns two-space JSON with a final LF.
   */
  private toText(content: IJsonObject): string {
    return `${JSON.stringify(content, null, 2)}\n`;
  }
}
