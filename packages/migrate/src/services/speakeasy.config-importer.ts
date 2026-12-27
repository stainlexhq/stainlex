import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';
import { rootPackagePath } from '@stainlex/release';

import {
  genignoreFileName,
  importedConfigFileName,
  importedWorkspaceFileName,
  speakeasyGenFileName,
  speakeasyGenLockFileName,
  speakeasyWorkflowFileName,
} from '../constants/speakeasy-files.constant.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportDetectRequest } from '../interfaces/i-import-detect-request.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import type { ISpeakeasyGenMapping } from '../interfaces/i-speakeasy-gen-mapping.js';
import type { ISpeakeasyImporterParts } from '../interfaces/i-speakeasy-importer-parts.js';
import type { ISpeakeasyLoadedSpec } from '../interfaces/i-speakeasy-loaded-spec.js';
import type { ISpeakeasyOverlayLoadRequest } from '../interfaces/i-speakeasy-overlay-load-request.js';
import type { ISpeakeasyPlanInput } from '../interfaces/i-speakeasy-plan-input.js';
import type { ISpeakeasyProject } from '../interfaces/i-speakeasy-project.js';
import type { ISpeakeasyProjectMapping } from '../interfaces/i-speakeasy-project-mapping.js';
import type { ISpeakeasyTargetChoice } from '../interfaces/i-speakeasy-target-choice.js';
import type { ISpeakeasyTargetFiles } from '../interfaces/i-speakeasy-target-files.js';
import type { IConfigImporter } from '../ports/config-importer.port.js';
import { hostedLocation } from '../constants/speakeasy-workflow-keys.constant.js';

/**
 * Imports a Speakeasy project into `stainlex.yml` (M19 plan task 1519; from Speakeasy §2, design
 * appendix §6.1).
 *
 * @remarks
 * - One import is one Speakeasy target, the API `--api` names. Its `gen.yaml`, `workflow.yaml`,
 *   overlays, `.genignore` and `x-speakeasy-*` annotations are mapped over the F9 bootstrap guess for
 *   the spec, so what Speakeasy never named is still filled.
 * - A source item that cannot map is an `Import/*` finding, never a key in `stainlex.yml` (P1). A plan
 *   with an Error that stops the import (no spec, several APIs) changes nothing.
 * - Speakeasy's files are never moved or deleted (design §4.4). The import writes `stainlex.yml`, the
 *   workspace file, and a `.release-please-manifest.json` seeded from `gen.lock`'s release version
 *   when the repository has none.
 */
export class SpeakeasyConfigImporter implements IConfigImporter {
  readonly source = ImportSource.speakeasy;

  /** The plan merges its keys over the shared guess itself. */
  readonly isConfigComplete = true;

  /**
   * @param parts - the reader, mappings, translators, guess and merge.
   */
  constructor(private readonly parts: ISpeakeasyImporterParts) {}

  /**
   * Looks for `.speakeasy/workflow.yaml` or `.speakeasy/gen.yaml`.
   *
   * @param request - where to look from.
   * @returns the project found, with its APIs and local specs, or `null`.
   * @throws SpeakeasyFileUnreadableException when a marker is not a YAML mapping.
   */
  detect(request: IImportDetectRequest): IImportSourceMatch | null {
    const root = resolve(request.startDirectory);
    const markerPaths = [speakeasyWorkflowFileName, speakeasyGenFileName]
      .map((name) => join(root, name))
      .filter((path) => existsSync(path));
    if (markerPaths.length === 0) {
      return null;
    }
    const project = this.parts.speakeasyProjectReaderService.read(root);
    return {
      source: ImportSource.speakeasy,
      rootDirectory: toPosixPath(root),
      markerPaths: markerPaths.map((path) => toPosixPath(path)),
      specPaths: this.listLocalSpecPaths(project, root),
      apiNames: this.parts.speakeasyTargetSelectionService.listApiNames(project),
    };
  }

  /**
   * Reads the project, converts it and plans the files.
   *
   * @param match - what `detect` found.
   * @param context - `--api`, `--spec`, `--org`.
   * @param collector - receives every item that cannot map, as an `Import/*` finding.
   * @returns the plan; one that changes nothing when the import cannot go on (an Error is raised).
   */
  async plan(
    match: IImportSourceMatch,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): Promise<IImportPlan> {
    const root = resolve(match.rootDirectory);
    const input = await this.settleInput(root, context, collector);
    if (input === null) {
      return this.toUnchangedPlan(root);
    }
    const mapped = await this.mapProject(input, collector);
    const { importSpecGuessService, importedConfigMergeService } = this.parts;
    const configText = importedConfigMergeService.merge(
      {
        guess: importSpecGuessService.guess(
          {
            spec: input.spec,
            organizationName: context.org,
            targets: [input.choice.kind],
          },
          collector,
        ),
        mappedFragments: mapped.fragments,
        specPath: toPosixPath(input.specPath),
      },
      collector,
    );
    return {
      configPath: join(root, importedConfigFileName),
      configText,
      workspaceFile: this.parts.speakeasyImportFilesService.renderWorkspaceFile(input, collector),
      workspaceFilePath: join(root, importedWorkspaceFileName),
      fileChanges: this.parts.speakeasyImportFilesService.planManifest(
        root,
        input.files,
        mapped.blockVersion,
      ),
      checklist: this.parts.speakeasyImportChecklistService.build(root),
    };
  }

  /**
   * Reads the project, picks the target and loads its spec with the overlays applied.
   *
   * @returns what the mapping needs, or `null` when the import cannot go on (an Error is raised).
   */
  private async settleInput(
    root: string,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): Promise<ISpeakeasyPlanInput | null> {
    const { parts } = this;
    const project = parts.speakeasyProjectReaderService.read(root);
    const choice = parts.speakeasyTargetSelectionService.select(project, context, collector);
    if (choice === null) {
      if (context.apiName === null) {
        parts.speakeasyWorkflowMappingService.reportHostedSources(project, collector);
      }
      return null;
    }
    const specPath = parts.speakeasyWorkflowMappingService.resolveSpecPath(
      { project, choice, context, projectDirectory: root },
      collector,
    );
    const loaded =
      specPath === null
        ? null
        : await this.loadSpecWithOverlays(
            { project, choice, projectDirectory: root, specPath },
            collector,
          );
    if (specPath === null || loaded === null) {
      return null;
    }
    const { spec, transforms } = loaded;
    return {
      root,
      project,
      choice,
      context,
      specPath,
      spec,
      transforms,
      files: this.readTargetFiles(project, choice, root),
    };
  }

  /**
   * Loads the spec as it is, translates the overlays against it, and loads it again with their
   * transforms applied when there are any (an overlay's `update` is judged against the raw spec).
   *
   * @returns the spec and the transforms, or `null` when the spec does not load.
   */
  private async loadSpecWithOverlays(
    request: ISpeakeasyOverlayLoadRequest,
    collector: DiagnosticCollector,
  ): Promise<ISpeakeasyLoadedSpec | null> {
    const { importSpecGuessService, speakeasyOverlayService } = this.parts;
    const { specPath } = request;
    const rawSpec = await importSpecGuessService.load(specPath, [], collector);
    if (rawSpec === null) {
      return null;
    }
    const transforms = speakeasyOverlayService.translate(
      {
        project: request.project,
        choice: request.choice,
        projectDirectory: request.projectDirectory,
        spec: rawSpec.bundledDocument,
      },
      collector,
    );
    const spec =
      transforms.length === 0
        ? rawSpec
        : await importSpecGuessService.load(specPath, transforms, collector);
    return spec === null ? null : { spec, transforms };
  }

  /** Every key the project maps: `gen.yaml`, the workflow, the overlays, `.genignore` and the annotations. */
  private async mapProject(
    input: ISpeakeasyPlanInput,
    collector: DiagnosticCollector,
  ): Promise<ISpeakeasyProjectMapping> {
    const { parts } = this;
    const { project, choice, files, spec } = input;
    const gen = this.mapGen(files, choice, collector);
    const fragments = [
      ...gen.fragments,
      ...parts.speakeasyWorkflowMappingService.mapTarget(project, choice, collector),
      ...(input.transforms.length === 0
        ? []
        : [{ keyPath: ['openapi', 'transforms'], value: [...input.transforms] }]),
      ...(await this.mapGenignore(files, input.root, choice, collector)),
      ...parts.specAnnotationConversionService.convert(
        {
          document: parts.speakeasySpecPrepareService.prepare(spec.bundledDocument),
          positions: spec.positions,
          rules: parts.annotationRules,
        },
        collector,
      ),
    ];
    return { fragments, blockVersion: gen.blockVersion };
  }

  /** A plan that changes nothing. */
  private toUnchangedPlan(root: string): IImportPlan {
    return {
      configPath: join(root, importedConfigFileName),
      configText: null,
      workspaceFile: null,
      workspaceFilePath: null,
      fileChanges: [],
      checklist: [],
    };
  }

  /** The local specs of every target, once each, in target order. */
  private listLocalSpecPaths(project: ISpeakeasyProject, root: string): readonly string[] {
    const { workflow } = project;
    const locations = (workflow?.targets ?? []).flatMap((target) => {
      const source = workflow?.sources.find(({ name }) => name === target.source);
      const [location, ...merged] = source?.inputLocations ?? [];
      return location === undefined || merged.length > 0 || hostedLocation.test(location)
        ? []
        : [toPosixPath(resolve(root, location))];
    });
    return [...new Set(locations)];
  }

  /** The directory relative to the project, POSIX, with `.` for the project itself. */
  private toRelativeDirectory(root: string, directory: string): string {
    const relativePath = toPosixPath(relative(root, directory));
    return relativePath === '' ? rootPackagePath : relativePath;
  }

  /** The chosen target's own `gen.yaml`, `gen.lock` and `.genignore`, falling back to the project's. */
  private readTargetFiles(
    project: ISpeakeasyProject,
    choice: ISpeakeasyTargetChoice,
    root: string,
  ): ISpeakeasyTargetFiles {
    const { speakeasyProjectReaderService } = this.parts;
    const output = choice.workflowTarget?.output ?? null;
    const directory = output === null ? root : resolve(root, output);
    const genignorePath = [join(directory, genignoreFileName), join(root, genignoreFileName)].find(
      (path) => existsSync(path),
    );
    return {
      directory,
      relativeDirectory: this.toRelativeDirectory(root, directory),
      gen:
        speakeasyProjectReaderService.readGen(join(directory, speakeasyGenFileName)) ?? project.gen,
      lock:
        speakeasyProjectReaderService.readLock(join(directory, speakeasyGenLockFileName)) ??
        project.lock,
      genignorePath: genignorePath ?? null,
    };
  }

  /** Maps the target's `gen.yaml`. */
  private mapGen(
    files: ISpeakeasyTargetFiles,
    choice: ISpeakeasyTargetChoice,
    collector: DiagnosticCollector,
  ): ISpeakeasyGenMapping {
    if (files.gen === null) {
      return { fragments: [], blockVersion: null };
    }
    return this.parts.speakeasyGenMappingService.map(
      { gen: files.gen, targetKind: choice.kind, lockRepoUrl: files.lock?.repoUrl ?? null },
      collector,
    );
  }

  /** `targets.<t>.keep_files` from the target's `.genignore`, rebased to the repository root. */
  private async mapGenignore(
    files: ISpeakeasyTargetFiles,
    root: string,
    choice: ISpeakeasyTargetChoice,
    collector: DiagnosticCollector,
  ): Promise<readonly IConfigFragment[]> {
    if (files.genignorePath === null) {
      return [];
    }
    const prefix = files.relativeDirectory === rootPackagePath ? '' : `${files.relativeDirectory}/`;
    const tracked = await this.parts.listTrackedFiles(root);
    const keepFiles = this.parts.ignoreFileService
      .toKeepFiles(
        {
          text: readFileSync(files.genignorePath, 'utf8'),
          filePath: toPosixPath(files.genignorePath),
          trackedFiles: tracked
            .filter((file) => file.startsWith(prefix))
            .map((file) => file.slice(prefix.length)),
        },
        collector,
      )
      .map((path) => `${prefix}${path}`);
    return keepFiles.length === 0
      ? []
      : [{ keyPath: ['targets', choice.kind, 'keep_files'], value: keepFiles }];
  }
}
