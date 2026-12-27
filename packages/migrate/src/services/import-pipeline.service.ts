import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import {
  configSchemaModeline,
  type IJsonObject,
  isJsonArray,
  isJsonObject,
  isJsonValue,
  type JsonValue,
  stainlexConfigFileName,
  stainlexPerProjectConfigSuffix,
  stainlexWorkspaceFileName,
  toPosixPath,
} from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';

import { ImportSource } from '../enums/import-source.enum.js';
import { ImportConfigUndiscoverableException } from '../exceptions/import-config-undiscoverable.exception.js';
import type { IConfigFragment } from '../interfaces/i-config-fragment.js';
import type { IImportPipelineParts } from '../interfaces/i-import-pipeline-parts.js';
import type { IImportPipelinePlan } from '../interfaces/i-import-pipeline-plan.js';
import type { IImportPipelineRequest } from '../interfaces/i-import-pipeline-request.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportPlanApplyRequest } from '../interfaces/i-import-plan-apply-request.js';
import type { IImportPlanApplyResult } from '../interfaces/i-import-plan-apply-result.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import type { IPlannedFileWrite } from '../interfaces/i-planned-file-write.js';

/** The config sections a method entry sits in: `resources.<r>(.subresources.<s>)*.methods.<m>`. */
const resourcesKey = 'resources';
const methodsKey = 'methods';

/**
 * The one import pipeline behind `init` and `migrate` (M19 design §4.2, D183): detect, plan, merge
 * over the bootstrap guess, check discovery, then guard and apply.
 *
 * @remarks
 * - Two entrances, one pipeline: `init` and `migrate --write` plan and apply through it, and
 *   `migrate` without `--write` prints the plan, so the preview is exactly what an apply does.
 * - Step 3 (merge): an importer whose `configText` holds only the keys its source maps
 *   (`isConfigComplete` false) gets the guess laid under it here: the pipeline loads the spec the
 *   planned workspace file names (through the planned `openapi.transforms`), makes the F9 guess for the planned organization and targets, and lays the
 *   importer's keys over it, so resources, models and auth the source never named are still filled.
 *   Each key is laid at its leaf, a method entry as a whole, so a mapped key never wipes a guessed
 *   sibling. The Stainless import is a lossless copy and never merges; an importer that merges over
 *   the shared guess itself declares its text complete.
 * - Step 4 (the config loads) is the caller's: core's `init` refuses a config that does not load
 *   with its own exception, the same check its bootstrap path runs.
 * - The same inputs always give the same plan (P3).
 */
export class ImportPipelineService {
  /**
   * @param parts - the importers, the detection, the guess, the merge, the apply step and the
   *   YAML reader.
   */
  constructor(private readonly parts: IImportPipelineParts) {}

  /**
   * Detects the source and plans its import, without writing anything.
   *
   * @param request - the user's choices and `--from`.
   * @param collector - receives every `Import/*` finding, and the guess's.
   * @returns the source and the plan, or `null` when there is no source to import (the caller runs
   *   the spec bootstrap, or says there is nothing to migrate).
   * @throws ImportSourceNotFoundException when `--from` names a source that is not there.
   * @throws PipelineStoppedException with `Import/AmbiguousSource` when several sources are found.
   * @throws ImportConfigUndiscoverableException when the plan's config would not be discovered.
   */
  async plan(
    request: IImportPipelineRequest,
    collector: DiagnosticCollector,
  ): Promise<IImportPipelinePlan | null> {
    const startDirectory = resolve(request.startDirectory);
    const projectDirectory = resolve(request.projectDirectory ?? startDirectory);
    const match = this.parts.importDetectionService.detect(
      {
        startDirectory: projectDirectory,
        from: request.from,
        isStainlexConfigPresent: this.findStainlexConfig(projectDirectory) !== null,
      },
      collector,
    );
    if (match === null) {
      return null;
    }
    const importer = this.parts.configImporters.find(({ source }) => source === match.source);
    const planned = await importer?.plan(match, { ...request, startDirectory }, collector);
    if (planned === undefined) {
      return null;
    }
    const plan =
      importer?.isConfigComplete === false
        ? await this.mergeOverGuess(planned, collector)
        : planned;
    this.assertDiscoverable(projectDirectory, plan);
    const completed = this.completeTargets(match, plan, collector);
    return { match, plan: await this.convertCodeSamples(match, completed, collector) };
  }

  /**
   * Guards the working tree and applies a plan (design §4.2 step 6, §3.3).
   *
   * @param request - the plan, the start directory, `--allow-dirty` and the import's findings.
   * @returns whether the sources were retired, and the undo.
   * @throws ImportWorkingTreeUnsafeException when the tree is not safe and `--allow-dirty` was not passed.
   * @throws ImportBackupExistsException when an earlier `--allow-dirty` backup is still there.
   * @throws ImportApplyInterruptedException when the apply stops part way; it carries the undo.
   */
  apply(request: IImportPlanApplyRequest): Promise<IImportPlanApplyResult> {
    return this.parts.importPlanApplyService.apply(request);
  }

  /**
   * Lists the files applying a plan would write now, as the apply step would: a file that already
   * holds its bytes is not one.
   *
   * @param plan - the plan.
   * @returns the writes, in the order they are made.
   */
  listWrites(plan: IImportPlan): readonly IPlannedFileWrite[] {
    return this.parts.importPlanApplyService.listWrites(plan);
  }

  /**
   * Finds the Stainless configs git tracks in the folders below a directory. With one there, the
   * project already has a config, so `init` must not guess a new one.
   *
   * @param startDirectory - the start directory, absolute.
   * @returns the configs, relative to it and POSIX; empty when there is none.
   */
  findStainlessConfigsBelow(startDirectory: string): Promise<readonly string[]> {
    return this.parts.stainlessImportSourceService.findConfigsBelow(startDirectory);
  }

  /**
   * Finds the config stainlex already has in the start directory: `stainlex.yml`, a per-project
   * `<name>.stainlex.yml`, or the file `.stainlex/workspace.json` names. With one there, foreign
   * sources are ignored (design §4.5), and `init` has nothing to set up (R40).
   *
   * @param startDirectory - the start directory, absolute.
   * @returns the config, absolute and POSIX, or `null` when there is none.
   */
  findStainlexConfig(startDirectory: string): string | null {
    const names = readdirSync(startDirectory).filter(
      (name) => name === stainlexConfigFileName || name.endsWith(stainlexPerProjectConfigSuffix),
    );
    const name = names.includes(stainlexConfigFileName) ? stainlexConfigFileName : names.sort()[0];
    if (name !== undefined) {
      return toPosixPath(join(startDirectory, name));
    }
    const workspacePath = join(startDirectory, stainlexWorkspaceFileName);
    const named = this.readNamedConfig(workspacePath, null);
    const configPath = named === null ? null : resolve(dirname(workspacePath), named);
    return configPath !== null && existsSync(configPath) ? toPosixPath(configPath) : null;
  }

  /**
   * Settles the target values a foreign source never names; the Stainless copy stays lossless.
   *
   * @param match - the source.
   * @param plan - the merged plan.
   * @param collector - receives a finding per value guessed or missing.
   * @returns the plan with the completed config.
   */
  private completeTargets(
    match: IImportSourceMatch,
    plan: IImportPlan,
    collector: DiagnosticCollector,
  ): IImportPlan {
    if (match.source === ImportSource.stainless || plan.configText === null) {
      return plan;
    }
    const { importTargetCompletionService, newTargetSetupService } = this.parts;
    const configText = newTargetSetupService.skipUnbuildableCli(
      importTargetCompletionService.complete(plan.configText, collector),
      collector,
    );
    return { ...plan, configText, workspaceFile: this.addOutputPaths(plan, configText, collector) };
  }

  /**
   * Adds the output path of a target the source built nowhere, such as a CLI, to the planned workspace
   * file (R92).
   *
   * @param plan - the plan.
   * @param configText - the completed config.
   * @param collector - receives a Note per path.
   * @returns the file's text; as planned when no path is missing.
   */
  private addOutputPaths(
    { workspaceFile, workspaceFilePath }: IImportPlan,
    configText: string,
    collector: DiagnosticCollector,
  ): string | null {
    if (workspaceFile === null || workspaceFilePath === null) {
      return workspaceFile;
    }
    const planned = this.parseJsonObject(workspaceFile);
    const completed = this.parts.newTargetSetupService.addOutputPaths(
      configText,
      planned,
      workspaceFilePath,
      collector,
    );
    return completed === planned ? workspaceFile : `${JSON.stringify(completed, null, 2)}\n`;
  }

  /**
   * Turns the hand-written `x-codeSamples` of a foreign project's spec into snippets, once (user
   * ruling N2). A Stainless project keeps its config as it is, so it builds the same SDK as before.
   *
   * @param match - the source.
   * @param plan - the completed plan.
   * @param collector - receives what was converted and what was not.
   * @returns the plan with a transform per converted operation; unchanged when it names no spec or
   *   the spec does not load, which the importer already reported.
   */
  private async convertCodeSamples(
    match: IImportSourceMatch,
    plan: IImportPlan,
    collector: DiagnosticCollector,
  ): Promise<IImportPlan> {
    const specPath = this.resolveSpecPath(plan);
    if (match.source === ImportSource.stainless || plan.configText === null || specPath === null) {
      return plan;
    }
    const transforms = this.readTransforms(this.parseConfig(plan.configText) ?? {});
    const spec = await this.parts.importSpecGuessService.load(
      specPath,
      transforms,
      new DiagnosticCollector(diagnosticCatalogue),
    );
    return spec === null
      ? plan
      : {
          ...plan,
          configText: this.parts.specCodeSamplesService.apply(
            spec,
            plan.configText,
            transforms,
            collector,
          ),
        };
  }

  /**
   * Lays a foreign source's keys over the F9 guess for its spec (design §4.2 step 3).
   *
   * @param plan - the importer's plan.
   * @param collector - receives the load's, the guess's and the merge's findings.
   * @returns the plan with the merged `stainlex.yml`; unchanged when the plan names no spec, its
   *   text is not a mapping, or the spec does not load (the findings say why).
   */
  private async mergeOverGuess(
    plan: IImportPlan,
    collector: DiagnosticCollector,
  ): Promise<IImportPlan> {
    const specPath = this.resolveSpecPath(plan);
    const config = plan.configText === null ? undefined : this.parseConfig(plan.configText);
    if (specPath === null || config === undefined) {
      return plan;
    }
    const { importSpecGuessService, importedConfigMergeService } = this.parts;
    const spec = await importSpecGuessService.load(
      specPath,
      this.readTransforms(config),
      collector,
    );
    if (spec === null) {
      return plan;
    }
    const organization = isJsonObject(config.organization) ? config.organization.name : undefined;
    const guess = importSpecGuessService.guess(
      {
        spec,
        organizationName: typeof organization === 'string' ? organization : null,
        targets: isJsonObject(config.targets) ? Object.keys(config.targets) : [],
      },
      collector,
    );
    const merged = importedConfigMergeService.merge(
      { guess, mappedFragments: this.toFragments(config, []), specPath },
      collector,
    );
    return { ...plan, configText: `${configSchemaModeline}\n${merged}` };
  }

  /**
   * The planned `openapi.transforms`, which the spec is loaded through before it is guessed from.
   *
   * @param config - the importer's config.
   * @returns the transforms, in order; none when the config has none.
   */
  private readTransforms(config: IJsonObject): readonly IJsonObject[] {
    const openapi = isJsonObject(config.openapi) ? config.openapi : {};
    return isJsonArray(openapi.transforms) ? openapi.transforms.filter(isJsonObject) : [];
  }

  /**
   * The spec the planned workspace file names, which `build` will read: `openapi_spec`, resolved
   * against the file's folder.
   *
   * @param plan - the plan.
   * @returns the spec, absolute and POSIX, or `null` when the plan writes no workspace file or it
   *   names no spec.
   */
  private resolveSpecPath(plan: IImportPlan): string | null {
    if (plan.workspaceFile === null || plan.workspaceFilePath === null) {
      return null;
    }
    const workspace: unknown = JSON.parse(plan.workspaceFile);
    const spec = isJsonValue(workspace) && isJsonObject(workspace) ? workspace.openapi_spec : null;
    return typeof spec === 'string'
      ? toPosixPath(resolve(dirname(plan.workspaceFilePath), spec))
      : null;
  }

  /**
   * Reads an importer's `configText` into its keys.
   *
   * @param configText - the planned `stainlex.yml`.
   * @returns the top-level mapping, or `undefined` when the text is not one.
   */
  private parseConfig(configText: string): IJsonObject | undefined {
    const { data } = this.parts.yamlSourceService.parse(
      stainlexConfigFileName,
      new TextEncoder().encode(configText),
    );
    return isJsonValue(data) && isJsonObject(data) ? data : undefined;
  }

  /**
   * Splits a mapped config into the fragments the merge lays over the guess: one per leaf (a
   * scalar or a sequence), and one per method entry as a whole, so the merge sees the endpoint it
   * binds. An empty mapping adds nothing: the guess for the same targets already holds the key.
   *
   * @param value - the value at `keyPath`.
   * @param keyPath - where it sits.
   * @returns the fragments, in document order.
   */
  private toFragments(value: JsonValue, keyPath: readonly string[]): readonly IConfigFragment[] {
    const isMethodEntry = keyPath[0] === resourcesKey && keyPath.at(-2) === methodsKey;
    if (!isJsonObject(value) || isMethodEntry) {
      return [{ keyPath, value }];
    }
    return Object.entries(value).flatMap(([key, child]) =>
      this.toFragments(child, [...keyPath, key]),
    );
  }

  /**
   * Checks that discovery from the start directory finds the planned config (design §4.2 step 5):
   * it sits in the start directory, or a workspace file there (planned, else already on disk) names
   * it.
   *
   * @param startDirectory - the start directory, absolute.
   * @param plan - the plan.
   * @throws ImportConfigUndiscoverableException when neither holds.
   */
  private assertDiscoverable(startDirectory: string, plan: IImportPlan): void {
    const configPath = toPosixPath(resolve(plan.configPath));
    if (toPosixPath(dirname(configPath)) === toPosixPath(startDirectory)) {
      return;
    }
    const workspacePath = plan.workspaceFilePath ?? join(startDirectory, stainlexWorkspaceFileName);
    const named = this.readNamedConfig(workspacePath, plan.workspaceFile);
    const isNamed =
      named !== null && toPosixPath(resolve(dirname(workspacePath), named)) === configPath;
    if (!isNamed) {
      throw new ImportConfigUndiscoverableException(configPath, toPosixPath(startDirectory));
    }
  }

  /**
   * The config a workspace file names (`stainless_config`): the planned text, else the file on disk.
   *
   * @param workspacePath - the workspace file, absolute.
   * @param plannedText - the planned workspace file, or `null` when the plan writes none.
   * @returns the path as written, relative to the file's folder, or `null` when there is no file or
   *   it names no config.
   */
  private readNamedConfig(workspacePath: string, plannedText: string | null): string | null {
    const text =
      plannedText ?? (existsSync(workspacePath) ? readFileSync(workspacePath, 'utf8') : null);
    const { stainless_config: named } =
      text === null ? { stainless_config: null } : this.parseJsonObject(text);
    return typeof named === 'string' ? named : null;
  }

  /** A JSON object's keys; none for text that is not one, which discovery reports when it reads it. */
  private parseJsonObject(text: string): IJsonObject {
    try {
      const value: unknown = JSON.parse(text);
      return isJsonValue(value) && isJsonObject(value) ? value : {};
    } catch {
      return {};
    }
  }
}
