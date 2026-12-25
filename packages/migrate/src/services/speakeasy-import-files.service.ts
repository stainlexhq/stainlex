import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { type IWorkspaceFile, stainlexDirectoryName, toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';
import {
  releaseManifestFileName,
  rootPackagePath,
  type ReleaseManifestService,
} from '@stainlex/release';

import {
  importedConfigFileName,
  importedOutputDirectory,
  importedWorkspaceFileName,
} from '../constants/speakeasy-files.constant.js';
import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import type { IImportFileChange } from '../interfaces/i-import-file-change.js';
import type { ISpeakeasyPlanInput } from '../interfaces/i-speakeasy-plan-input.js';
import type { ISpeakeasyTargetFiles } from '../interfaces/i-speakeasy-target-files.js';
import type { SpeakeasyFindingService } from './speakeasy-finding.service.js';

/**
 * Plans the files a Speakeasy import writes besides `stainlex.yml` (M19 plan task 1519): the
 * workspace file and a seeded release manifest.
 */
export class SpeakeasyImportFilesService {
  /**
   * @param releaseManifestService - prints the seeded `.release-please-manifest.json`.
   * @param speakeasyFindingService - raises the finding for a workspace file that already exists.
   */
  public constructor(
    private readonly releaseManifestService: ReleaseManifestService,
    private readonly speakeasyFindingService: SpeakeasyFindingService,
  ) {}

  /**
   * The workspace file: the spec, the config and the target's output path, relative to
   * `.stainlex/`. A source whose output is the repository root writes to `sdks/<target>`, as `init`
   * does, since an output path may not contain the project.
   */
  public renderWorkspaceFile(
    input: ISpeakeasyPlanInput,
    collector: DiagnosticCollector,
  ): string | null {
    const { root, choice, files } = input;
    const workspacePath = join(root, importedWorkspaceFileName);
    if (existsSync(workspacePath)) {
      this.speakeasyFindingService.partialMapping(
        null,
        [],
        `${toPosixPath(workspacePath)} already exists and is kept, so check that it names the spec, the config and the ${choice.kind} output path.`,
        collector,
      );
      return null;
    }
    const outputPath =
      files.relativeDirectory === rootPackagePath
        ? `${importedOutputDirectory}/${choice.kind}`
        : files.relativeDirectory;
    const workspaceDirectory = join(root, stainlexDirectoryName);
    const toWorkspaceRelative = (path: string): string =>
      toPosixPath(relative(workspaceDirectory, resolve(root, path)));
    const workspaceFile: IWorkspaceFile = {
      openapi_spec: toPosixPath(relative(workspaceDirectory, input.specPath)),
      stainless_config: toWorkspaceRelative(importedConfigFileName),
      targets: { [choice.kind]: { output_path: toWorkspaceRelative(outputPath) } },
    };
    return `${JSON.stringify(workspaceFile, null, 2)}\n`;
  }

  /** `.release-please-manifest.json`, seeded with the released version when the repository has none. */
  public planManifest(
    root: string,
    files: ISpeakeasyTargetFiles,
    blockVersion: string | null,
  ): readonly IImportFileChange[] {
    const version = files.lock?.releaseVersion ?? blockVersion;
    const manifestPath = join(root, releaseManifestFileName);
    if (version === null || existsSync(manifestPath)) {
      return [];
    }
    return [
      {
        kind: ImportFileChangeKind.write,
        path: manifestPath,
        destination: null,
        text: this.releaseManifestService.write({
          entries: [{ path: files.relativeDirectory, version }],
          format: { indent: '  ', trailingNewline: true },
        }),
      },
    ];
  }
}
