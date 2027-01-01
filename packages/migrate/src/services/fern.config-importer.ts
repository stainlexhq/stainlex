import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import {
  type IJsonObject,
  type IWorkspaceFile,
  stainlexWorkspaceFileName,
  toPosixPath,
} from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';

import {
  apisDirectoryName,
  fernConfigFileName,
  fernDirectoryName,
  fernIgnoreFileName,
  fernTokenSecretName,
  fernWorkflowPrefix,
  stainlexConfigFileName,
} from '../constants/fern-project.constant.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IFernConfigImporterParts } from '../interfaces/i-fern-config-importer-parts.js';
import type { IFernLoadedSpec } from '../interfaces/i-fern-loaded-spec.js';
import type { IFernPlanInputs } from '../interfaces/i-fern-plan-inputs.js';
import type { IFernSpecLoadRequest } from '../interfaces/i-fern-spec-load-request.js';
import type { IFernProject } from '../interfaces/i-fern-project.js';
import type { IImportChecklistItem } from '../interfaces/i-import-checklist-item.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportDetectRequest } from '../interfaces/i-import-detect-request.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import type { IConfigImporter } from '../ports/config-importer.port.js';
import { reportPartialMappingAt } from './import-finding.js';

/**
 * Imports a Fern project into `stainlex.yml` (M19 task 1517, from-fern �1��3).
 *
 * @remarks
 * - **Detect.** `fern/fern.config.json` marks the project; `fern/apis/<name>/` folders name its APIs.
 * - **Plan.** The config files give the organization, targets, repositories, output paths and
 *   reviewers; the overrides and overlays become `openapi.transforms`; the `x-fern-*` annotations
 *   become config through the annotation engine (task 1518); `.fernignore` becomes `keep_files`.
 *   The bootstrap fills what Fern never named. The spec and the Fern files are never changed.
 * - **Overrides.** An override file is a partial OpenAPI document merged over the spec, so it
 *   becomes transforms on the root's keys. UNCONFIRMED: that stainlex's `merge` and Fern's override
 *   merge treat arrays alike.
 * - **Workspace file.** The spec sits under `fern/`, so the plan always writes
 *   `.stainlex/workspace.json` naming it and the config (design �4.2 step 5).
 * - What cannot map is an `Import/*` finding, and then the plan may be empty (P1).
 */
export class FernConfigImporter implements IConfigImporter {
  /** The source this adapter imports. */
  public readonly source = ImportSource.fern;

  /** The plan merges its keys over the shared guess itself. */
  public readonly isConfigComplete = true;

  /**
   * @param parts - the readers, mappers, engine and translators the import runs through.
   */
  public constructor(private readonly parts: IFernConfigImporterParts) {}

  /** @inheritdoc */
  public detect(request: IImportDetectRequest): IImportSourceMatch | null {
    const fernDirectory = join(request.startDirectory, fernDirectoryName);
    const markerPath = join(fernDirectory, fernConfigFileName);
    if (!existsSync(markerPath)) {
      return null;
    }
    const apisDirectory = join(fernDirectory, apisDirectoryName);
    const apiNames = existsSync(apisDirectory)
      ? readdirSync(apisDirectory, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort((left, right) => (left < right ? -1 : Number(left > right)))
      : [];
    return {
      source: ImportSource.fern,
      rootDirectory: toPosixPath(request.startDirectory),
      markerPaths: [toPosixPath(markerPath)],
      specPaths: [],
      apiNames,
    };
  }

  /** @inheritdoc */
  public async plan(
    match: IImportSourceMatch,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): Promise<IImportPlan> {
    const configPath = toPosixPath(join(match.rootDirectory, stainlexConfigFileName));
    const project = this.parts.fernProjectReaderService.read(match, context, collector);
    if (project === null) {
      return this.toEmptyPlan(configPath);
    }
    const [specSource] = project.specs;
    const specPath = context.specOverrides[0] ?? specSource?.path ?? null;
    if (specPath === null) {
      return this.toEmptyPlan(configPath);
    }
    const loadedSpec = await this.loadSpec(
      { project, specSource, specPath, context, rootDirectory: match.rootDirectory },
      collector,
    );
    if (loadedSpec === null) {
      return this.toEmptyPlan(configPath);
    }
    const fragments = await this.toFragments(project, context, loadedSpec, collector);
    return this.toPlan(
      match,
      project,
      { specPath, configPath, fragments, guess: loadedSpec.guess },
      collector,
    );
  }

  /** The keys mapped from Fern: the annotations, then the config files and the ignore files. */
  private async toFragments(
    project: IFernProject,
    context: IImportContext,
    loadedSpec: IFernLoadedSpec,
    collector: DiagnosticCollector,
  ): Promise<readonly IConfigFragment[]> {
    this.reportOrganization(project, context, collector);
    const { spec, transforms } = loadedSpec;
    const annotations = this.parts.specAnnotationConversionService.convert(
      {
        document: spec.bundledDocument,
        positions: spec.positions,
        rules: this.parts.annotationRules,
      },
      collector,
    );
    return [
      ...annotations,
      ...this.parts.fernConfigFragmentService.toFragments(
        { project, transforms, keepFilesByTarget: await this.readKeepFiles(project, collector) },
        collector,
      ),
    ];
  }

  /** The spec loaded through the project's overrides and overlays, with the transforms they became; `null` when it did not load. */
  private async loadSpec(
    request: IFernSpecLoadRequest,
    collector: DiagnosticCollector,
  ): Promise<IFernLoadedSpec | null> {
    const { project, context } = request;
    const { importSpecGuessService } = this.parts;
    const transforms = await this.readTransforms(request, collector);
    const spec =
      transforms === null
        ? null
        : await importSpecGuessService.load(request.specPath, transforms, collector);
    if (transforms === null || spec === null) {
      return null;
    }
    const guess = importSpecGuessService.guess(
      {
        spec,
        organizationName: context.org ?? project.organization,
        targets:
          project.targets.length > 0
            ? project.targets.map(({ target }) => target)
            : context.targets,
      },
      collector,
    );
    return { spec, guess, transforms };
  }

  /**
   * The overrides, then the overlays, as transforms: each is written against the spec as the files
   * before it leave it, so the spec is loaded as it is, then with the overrides.
   *
   * @returns the transforms, or `null` when the spec did not load (the findings say why).
   */
  private async readTransforms(
    request: IFernSpecLoadRequest,
    collector: DiagnosticCollector,
  ): Promise<readonly IJsonObject[] | null> {
    const { importSpecGuessService, fernSpecTransformService } = this.parts;
    const { specSource, rootDirectory, specPath } = request;
    const raw = await importSpecGuessService.load(specPath, [], collector);
    if (raw === null) {
      return null;
    }
    const overrides = fernSpecTransformService.readOverrides(
      specSource,
      { rootDirectory, document: raw.bundledDocument },
      collector,
    );
    const overridden = await importSpecGuessService.load(specPath, overrides, collector);
    return overridden === null
      ? null
      : [
          ...overrides,
          ...fernSpecTransformService.readOverlays(
            { specSource, rootDirectory },
            overridden.bundledDocument,
            collector,
          ),
        ];
  }

  /** `organization.name` copies Fern's slug, which may differ from the display name (from-fern �2). */
  private reportOrganization(
    project: IFernProject,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): void {
    if (project.organization !== null && context.org === null) {
      reportPartialMappingAt(
        collector,
        {
          message: `organization.name is Fern's organization slug \`${project.organization}\`, which may differ from the display name`,
          fix: 'Check organization.name in stainlex.yml, or pass `--org`.',
          reason:
            'Fern fern.config.json (https://buildwithfern.com/learn/sdks/current/overview/project-structure, retrieved 2026-12-24)',
        },
        { file: project.configFile, line: null },
      );
    }
  }

  /** The plan of an import that stopped on a finding: it writes nothing. */
  private toEmptyPlan(configPath: string): IImportPlan {
    return {
      configPath,
      configText: null,
      workspaceFile: null,
      workspaceFilePath: null,
      fileChanges: [],
      checklist: [],
    };
  }

  /** The `.fernignore` paths of each target's local SDK repository, by target. */
  private async readKeepFiles(
    project: IFernProject,
    collector: DiagnosticCollector,
  ): Promise<ReadonlyMap<string, readonly string[]>> {
    const entries = await Promise.all(
      project.targets.map(async ({ target, outputPath }): Promise<[string, readonly string[]]> => {
        const ignorePath = outputPath === null ? null : join(outputPath, fernIgnoreFileName);
        if (outputPath === null || ignorePath === null || !existsSync(ignorePath)) {
          return [target, []];
        }
        const keepFiles = this.parts.ignoreFileService.toKeepFiles(
          {
            text: readFileSync(ignorePath, 'utf8'),
            filePath: toPosixPath(ignorePath),
            trackedFiles: await this.parts.trackedFileLister.list(outputPath),
          },
          collector,
        );
        return [target, keepFiles];
      }),
    );
    return new Map(entries);
  }

  /** The plan: `stainlex.yml` merged over the guess, the workspace file and the checklist. */
  private toPlan(
    match: IImportSourceMatch,
    project: IFernProject,
    inputs: IFernPlanInputs,
    collector: DiagnosticCollector,
  ): IImportPlan {
    const { configPath, specPath, fragments, guess } = inputs;
    const text = this.parts.importedConfigMergeService.merge(
      { guess, mappedFragments: fragments, specPath },
      collector,
    );
    const workspaceFilePath = toPosixPath(join(match.rootDirectory, stainlexWorkspaceFileName));
    return {
      configPath,
      configText: existsSync(configPath) && readFileSync(configPath, 'utf8') === text ? null : text,
      workspaceFile: this.renderWorkspaceFile(workspaceFilePath, configPath, specPath, project),
      workspaceFilePath,
      fileChanges: [],
      checklist: this.listChecklist(match.rootDirectory),
    };
  }

  /** `.stainlex/workspace.json`: the spec, the config and each local output path, relative to the file. */
  private renderWorkspaceFile(
    workspaceFilePath: string,
    configPath: string,
    specPath: string,
    project: IFernProject,
  ): string {
    const fileDirectory = dirname(workspaceFilePath);
    const toFileRelative = (path: string): string => toPosixPath(relative(fileDirectory, path));
    const outputs = project.targets.flatMap(({ target, outputPath }) =>
      outputPath === null ? [] : [[target, { output_path: toFileRelative(outputPath) }] as const],
    );
    const workspaceFile: IWorkspaceFile = {
      openapi_spec: toFileRelative(specPath),
      stainless_config: toFileRelative(configPath),
      ...(outputs.length === 0 ? {} : { targets: Object.fromEntries(outputs) }),
    };
    return `${JSON.stringify(workspaceFile, null, 2)}\n`;
  }

  /** The steps outside the repository: Fern's workflows and secret, and the folder itself (design §4.4). */
  private listChecklist(rootDirectory: string): readonly IImportChecklistItem[] {
    const workflowsDirectory = join(rootDirectory, '.github', 'workflows');
    const workflows = existsSync(workflowsDirectory)
      ? readdirSync(workflowsDirectory)
          .filter((name) => name.startsWith(fernWorkflowPrefix))
          .sort((left, right) => (left < right ? -1 : Number(left > right)))
      : [];
    return [
      ...workflows.map((name) => ({
        location: `.github/workflows/${name}`,
        action:
          'Delete it once you stop using Fern; the stainlex action, `stainlexhq/stainlex/push@action-v0`, replaces it.',
      })),
      {
        location: `${fernTokenSecretName} repository secret`,
        action: 'Delete it once you stop using Fern.',
      },
      {
        location: `${fernDirectoryName}/`,
        action: 'Can be removed once you stop using Fern; stainlex never reads it again.',
      },
    ];
  }
}
