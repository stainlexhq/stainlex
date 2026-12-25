import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import {
  type IJsonObject,
  isJsonObject,
  isJsonValue,
  type ITransformConfig,
  type IWorkspaceFile,
  stainlexWorkspaceFileName,
  toPosixPath,
} from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { IParsedYaml } from '@stainlex/source-positions';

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
import type { IFernConfigImporterParts } from '../interfaces/i-fern-config-importer-parts.js';
import type { IFernLoadedSpec } from '../interfaces/i-fern-loaded-spec.js';
import type { IFernOverlayRequest } from '../interfaces/i-fern-overlay-request.js';
import type { IFernPlanInputs } from '../interfaces/i-fern-plan-inputs.js';
import type { IFernSpecLoadRequest } from '../interfaces/i-fern-spec-load-request.js';
import type { IFernProject } from '../interfaces/i-fern-project.js';
import type { IFernSpecSource } from '../interfaces/i-fern-spec-source.js';
import type { IImportChecklistItem } from '../interfaces/i-import-checklist-item.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportDetectRequest } from '../interfaces/i-import-detect-request.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import type { IConfigImporter } from '../ports/config-importer.port.js';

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
 *   becomes one `merge` transform at `$`. UNCONFIRMED: that stainlex's `merge` and Fern's override
 *   merge treat arrays alike.
 * - **Workspace file.** The spec sits under `fern/`, so the plan always writes
 *   `.stainlex/workspace.json` naming it and the config (design �4.2 step 5).
 * - What cannot map is an `Import/*` finding, and then the plan may be empty (P1).
 */
export class FernConfigImporter implements IConfigImporter {
  /** The source this adapter imports. */
  public readonly source = ImportSource.fern;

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
    const { loaded, transforms } = loadedSpec;
    const annotations = this.parts.specAnnotationConversionService.convert(
      {
        document: loaded.spec.bundledDocument,
        positions: loaded.spec.positions,
        rules: this.parts.annotationRules,
      },
      collector,
    );
    const fragments = [
      ...annotations,
      ...this.parts.fernConfigFragmentService.toFragments(
        { project, transforms, keepFilesByTarget: await this.readKeepFiles(project, collector) },
        collector,
      ),
    ];
    return this.toPlan(match, project, { specPath, configPath, fragments, loaded }, collector);
  }

  /** The spec loaded through the project's overrides and overlays, with the transforms they became; `null` when it did not load. */
  private async loadSpec(
    request: IFernSpecLoadRequest,
    collector: DiagnosticCollector,
  ): Promise<IFernLoadedSpec | null> {
    const { project, context } = request;
    const overrides = this.readOverrides(request.specSource, request.rootDirectory, collector);
    const overridden = await this.parts.importSpecGuessService.loadSpec(
      {
        specPath: request.specPath,
        transforms: overrides.map((transform) => this.toTransformConfig(transform)),
      },
      collector,
    );
    if (overridden === null) {
      return null;
    }
    const overlays = this.readOverlays(
      { specSource: request.specSource, rootDirectory: request.rootDirectory },
      overridden.bundledDocument,
      collector,
    );
    const transforms = [...overrides, ...overlays];
    const loaded = await this.parts.importSpecGuessService.guess(
      {
        specPath: request.specPath,
        organizationName: context.org ?? project.organization,
        targets:
          project.targets.length > 0
            ? project.targets.map(({ target }) => target)
            : context.targets,
        transforms: transforms.map((transform) => this.toTransformConfig(transform)),
      },
      collector,
    );
    return loaded === null ? null : { loaded, transforms };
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

  /** The spec's override files, as `merge` transforms at `$`, in the order Fern applies them. */
  private readOverrides(
    spec: IFernSpecSource | undefined,
    rootDirectory: string,
    collector: DiagnosticCollector,
  ): readonly IJsonObject[] {
    return (spec?.overrides ?? []).flatMap((path) => {
      const override = this.parseFile(path, collector);
      const displayPath = toPosixPath(relative(rootDirectory, path));
      const value = override !== null && isJsonValue(override.data) ? override.data : null;
      return value === null || !isJsonObject(value)
        ? []
        : [{ command: 'merge', reason: displayPath, args: { target: '$', value } }];
    });
  }

  /**
   * The spec's overlay files, as transforms; Fern applies them after the overrides
   * (https://buildwithfern.com/learn/api-definitions/openapi/overlays, retrieved 2026-12-24), so
   * their targets are read against the spec with the overrides applied.
   */
  private readOverlays(
    request: IFernOverlayRequest,
    spec: IJsonObject,
    collector: DiagnosticCollector,
  ): readonly IJsonObject[] {
    return (request.specSource?.overlays ?? []).flatMap((path) => {
      const overlay = this.parseFile(path, collector);
      return overlay === null
        ? []
        : this.parts.overlayTransformService.translate(
            {
              overlay,
              displayPath: toPosixPath(relative(request.rootDirectory, path)),
              spec,
            },
            collector,
          );
    });
  }

  /** A YAML or JSON file parsed with positions, or `null` (with `Import/MissingValue`) when it is absent. */
  private parseFile(path: string, collector: DiagnosticCollector): IParsedYaml | null {
    if (!existsSync(path)) {
      this.parts.importFindingService.missingValue(
        {
          message: `The override or overlay file ${path} does not exist`,
          file: path,
          line: null,
          specPointer: null,
          source:
            'Fern overrides and overlays (https://buildwithfern.com/learn/api-definitions/openapi/overrides, retrieved 2026-12-24)',
          fix: 'Restore the file, or remove it from the Fern config, and re-run.',
        },
        collector,
      );
      return null;
    }
    return this.parts.yamlSourceService.parse(
      path,
      new TextEncoder().encode(readFileSync(path, 'utf8')),
    );
  }

  /** The loader's typed form of a transform entry this importer wrote or translated. */
  private toTransformConfig(entry: IJsonObject): ITransformConfig {
    const { command, reason, args } = entry;
    return {
      command: typeof command === 'string' ? command : undefined,
      reason: typeof reason === 'string' ? reason : undefined,
      args: isJsonObject(args)
        ? { target: typeof args.target === 'string' ? args.target : undefined, value: args.value }
        : undefined,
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

  private toPlan(
    match: IImportSourceMatch,
    project: IFernProject,
    inputs: IFernPlanInputs,
    collector: DiagnosticCollector,
  ): IImportPlan {
    const { configPath, specPath, fragments, loaded } = inputs;
    const text = this.parts.importedConfigMergeService.merge(
      { guess: loaded.guess, mappedFragments: fragments, specPath },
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
        action: 'Delete it once you stop using Fern; the stainlex action workflow replaces it.',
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
