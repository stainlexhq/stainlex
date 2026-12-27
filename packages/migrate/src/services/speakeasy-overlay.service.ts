import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { type IJsonObject, isJsonObject, isJsonValue, toPosixPath } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { IParsedYaml, YamlSourceService } from '@stainlex/source-positions';

import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import {
  overlayVersionKey,
  speakeasyDirectoryName,
  speakeasyGenFileName,
  speakeasyWorkflowFileName,
} from '../constants/speakeasy-files.constant.js';
import { nothingToDo } from '../constants/speakeasy-gen-keys.constant.js';
import { hostedLocation } from '../constants/speakeasy-workflow-keys.constant.js';
import type { ISpeakeasyOverlayRequest } from '../interfaces/i-speakeasy-overlay-request.js';
import type { ISpeakeasyProject } from '../interfaces/i-speakeasy-project.js';
import type { ISpeakeasyTargetChoice } from '../interfaces/i-speakeasy-target-choice.js';
import type { OverlayTransformService } from './overlay-transform.service.js';
import type { SpeakeasyFindingService } from './speakeasy-finding.service.js';

/**
 * Turns the OpenAPI Overlay files of a Speakeasy project into `openapi.transforms` entries (M19 plan
 * task 1519; from Speakeasy §3), through `OverlayTransformService`.
 *
 * @remarks
 * - The overlays are the ones the target's source lists, in order. A hosted overlay is Error
 *   `Import/SpecNotLocal`, a missing file is Error `Import/MissingValue`, and an entry with no
 *   `location` (such as `fallbackCodeSamples`) is a Note.
 * - An overlay file in `.speakeasy/` that no source lists is still translated, since Speakeasy keeps
 *   such files beside the workflow (the pinned mistral `python-overlay.yaml` is one), with Warning
 *   `Import/PartialMapping`: stainlex has no per-target transform, so it applies to every target.
 *   UNCONFIRMED: how Speakeasy applies an unlisted overlay file.
 */
export class SpeakeasyOverlayService {
  /**
   * @param yamlSourceService - parses each overlay with its positions.
   * @param overlayTransformService - translates the actions.
   * @param speakeasyFindingService - raises the findings.
   */
  public constructor(
    private readonly yamlSourceService: YamlSourceService,
    private readonly overlayTransformService: OverlayTransformService,
    private readonly speakeasyFindingService: SpeakeasyFindingService,
  ) {}

  /**
   * Translates the overlays.
   *
   * @param request - the files read, the target, the project directory and the spec as loaded.
   * @param collector - receives the findings.
   * @returns the transforms, listed overlays first in order, then unlisted files by name.
   */
  public translate(
    request: ISpeakeasyOverlayRequest,
    collector: DiagnosticCollector,
  ): readonly IJsonObject[] {
    const { project, choice, projectDirectory } = request;
    const listed = this.listReferencedPaths(project, choice, projectDirectory, collector);
    const unlisted = this.listUnreferencedPaths(projectDirectory, listed);
    return [
      ...listed.flatMap((path) => this.translateFile(path, request, collector)),
      ...unlisted.flatMap((path) => {
        this.speakeasyFindingService.partialMapping(
          null,
          [],
          `${this.toDisplayPath(path, projectDirectory)} is not listed in workflow.yaml and stainlex has no per-target transform, so its actions apply to every target.`,
          collector,
        );
        return this.translateFile(path, request, collector);
      }),
    ];
  }

  /** The listed overlays' absolute paths, in order; hosted and missing ones are reported and left out. */
  private listReferencedPaths(
    project: ISpeakeasyProject,
    choice: ISpeakeasyTargetChoice,
    projectDirectory: string,
    collector: DiagnosticCollector,
  ): readonly string[] {
    const { workflow } = project;
    const source = workflow?.sources.find(({ name }) => name === choice.workflowTarget?.source);
    if (workflow === null || source === undefined) {
      return [];
    }
    return source.overlays.flatMap((overlay) => {
      const segments = ['sources', source.name, 'overlays', String(overlay.index)];
      if (overlay.location === null) {
        this.speakeasyFindingService.notImported(
          workflow.file,
          segments,
          {
            why: "an overlay entry with no `location`, such as `fallbackCodeSamples`, which feeds Speakeasy's hosted code samples",
            fix: nothingToDo,
          },
          collector,
        );
        return [];
      }
      const path = resolve(projectDirectory, overlay.location);
      const problem = hostedLocation.test(overlay.location)
        ? { code: importDiagnosticCodes.specNotLocal, why: 'is hosted' }
        : existsSync(path)
          ? null
          : { code: importDiagnosticCodes.missingValue, why: 'does not exist' };
      if (problem !== null) {
        this.speakeasyFindingService.report(
          {
            code: problem.code,
            severity: DiagnosticSeverity.error,
            file: workflow.file,
            segments: [...segments, 'location'],
            message: `The overlay ${overlay.location} ${problem.why}, so its actions are not imported.`,
            fix: 'Export the overlay into the repository and re-run.',
            reason: 'from-speakeasy-v1.md §3: overlays.',
          },
          collector,
        );
        return [];
      }
      return [path];
    });
  }

  /** The Overlay files in `.speakeasy/` that no source lists, by name. */
  private listUnreferencedPaths(
    projectDirectory: string,
    listed: readonly string[],
  ): readonly string[] {
    const directory = join(projectDirectory, speakeasyDirectoryName);
    if (!existsSync(directory)) {
      return [];
    }
    const own = [speakeasyWorkflowFileName, speakeasyGenFileName].map((name) =>
      resolve(projectDirectory, name),
    );
    return readdirSync(directory)
      .filter((name) => /\.ya?ml$/.test(name))
      .toSorted()
      .map((name) => resolve(directory, name))
      .filter((path) => !own.includes(path) && !listed.includes(path))
      .filter((path) => this.isOverlay(this.parse(path)));
  }

  /** Translates one overlay file. */
  private translateFile(
    path: string,
    request: ISpeakeasyOverlayRequest,
    collector: DiagnosticCollector,
  ): readonly IJsonObject[] {
    return this.overlayTransformService.translate(
      {
        overlay: this.parse(path),
        displayPath: this.toDisplayPath(path, request.projectDirectory),
        spec: request.spec,
      },
      collector,
    );
  }

  /** Whether the document opens with the Overlay version key. */
  private isOverlay(parsed: IParsedYaml): boolean {
    const { data } = parsed;
    return isJsonValue(data) && isJsonObject(data) && Object.hasOwn(data, overlayVersionKey);
  }

  /** Parses a file under the name the user knows it by. */
  private parse(path: string): IParsedYaml {
    return this.yamlSourceService.parse(toPosixPath(path), readFileSync(path));
  }

  /** The path relative to the project, POSIX. */
  private toDisplayPath(path: string, projectDirectory: string): string {
    return toPosixPath(relative(projectDirectory, path));
  }
}
