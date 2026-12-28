import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { stainlexConfigFileName, stainlexWorkspaceFileName, toPosixPath } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportChecklistItem } from '../interfaces/i-import-checklist-item.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportDetectRequest } from '../interfaces/i-import-detect-request.js';
import type { IImportFileChange } from '../interfaces/i-import-file-change.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import type { IStainlessConfigMove } from '../interfaces/i-stainless-config-move.js';
import type { IStainlessImportDraft } from '../interfaces/i-stainless-import-draft.js';
import type { IStainlessImportSources } from '../interfaces/i-stainless-import-sources.js';
import type { IStainlessImporterParts } from '../interfaces/i-stainless-importer-parts.js';
import type { IStainlessWorkspacePlan } from '../interfaces/i-stainless-workspace-plan.js';
import type { IStainlessWorkspaceSource } from '../interfaces/i-stainless-workspace-source.js';
import type { IConfigImporter } from '../ports/config-importer.port.js';
import { toUnchangedPlan } from './unchanged-import-plan.function.js';

/**
 * Imports a Stainless project into `stainlex.yml` (M19 design appendix §5.2, D185): a lossless copy
 * of the config, the workspace file moved under `.stainlex/`, and a checklist for what lies outside
 * the repository.
 *
 * @remarks
 * - Config-repo files move; SDK-repo files keep their names (D185). Each Stainless-named config is
 *   moved with `git mv` to its stainlex name and rewritten in three places only, the modeline, the
 *   `targets.node` rename (C1, C2, C6) and the `skip: true` of a CLI that cannot be built (R92). The Stainless import never merges with a bootstrap guess.
 * - The config the workspace pointer names wins, then the catalogue's first config, then the 0.3.0
 *   `init`'s `stainlex.yml` beside a Stainless workspace file (workspace move only).
 * - Discovery from the start directory finds the planned config: through the moved workspace file,
 *   `stainlex.yml` in the start directory, or a new pointer (design §4.2 step 5).
 * - The plan is data and writes nothing; the same files always plan the same bytes (P3). No record
 *   file is planned or read: git keeps the old bytes (D189).
 * - With `stainlex.yml` already present beside a Stainless file, the import derives again and
 *   compares bytes (design §4.5): equal, it finishes the half-done import; different, it raises
 *   `Migration/LeftoverStainlessFile` and plans nothing.
 */
export class StainlessConfigImporter implements IConfigImporter {
  readonly source = ImportSource.stainless;

  /** A lossless copy: the pipeline merges nothing under it (design §4.3). */
  readonly isConfigComplete = true;

  /**
   * @param parts - the source finder, the config derivation, the workspace planner and the
   *   checklist.
   */
  constructor(private readonly parts: IStainlessImporterParts) {}

  /**
   * Looks for Stainless config-repo files by the catalogue.
   *
   * @param request - where to look from.
   * @returns the files found, with the project they describe, or `null` when there is none.
   */
  detect(request: IImportDetectRequest): IImportSourceMatch | null {
    const sources = this.parts.stainlessImportSourceService.findSources(request.startDirectory);
    if (sources === null) {
      return null;
    }
    return {
      source: ImportSource.stainless,
      rootDirectory: sources.projectRoot,
      markerPaths: sources.markerPaths,
      specPaths: [],
      apiNames: [],
    };
  }

  /**
   * Plans the import.
   *
   * @param match - what `detect` found.
   * @param context - the start directory; the Stainless import reads no other choice, as the copy is
   *   lossless.
   * @param collector - the import's findings.
   * @returns the plan; one that changes nothing when the config cannot be found (an Error).
   * @throws ImportSourceUnreadableException when the workspace file is not a JSON object.
   */
  async plan(
    match: IImportSourceMatch,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): Promise<IImportPlan> {
    const startDirectory = resolve(context.startDirectory);
    const projectDirectory = resolve(context.projectDirectory ?? startDirectory);
    const draft = this.draftImport(startDirectory, projectDirectory, collector);
    if (draft === null) {
      return toUnchangedPlan(join(match.rootDirectory, stainlexConfigFileName));
    }
    const divergedPaths = this.findDivergedPaths(draft);
    if (divergedPaths.length > 0) {
      this.reportLeftover(startDirectory, draft, divergedPaths, collector);
      return toUnchangedPlan(draft.configPath);
    }
    const checklist = await this.parts.stainlessImportChecklistService.buildChecklist({
      startDirectory,
      retiredPaths: this.listRetiredPaths(draft),
      unnamedConfigPaths: draft.unnamedConfigPaths,
    });
    return {
      ...this.toPlan(draft, checklist),
      unnamedConfigPaths: this.listUndiscoveredConfigs(draft, startDirectory, projectDirectory),
    };
  }

  /**
   * Works out every file the import moves, writes and removes.
   *
   * @param startDirectory - the directory the import runs in, absolute; findings name files from here.
   * @param projectDirectory - where the Stainless project is, absolute.
   * @param collector - the import's findings.
   * @returns the draft, or `null` when there is no source or no config (reported).
   */
  private draftImport(
    startDirectory: string,
    projectDirectory: string,
    collector: DiagnosticCollector,
  ): IStainlessImportDraft | null {
    const { stainlessImportSourceService, stainlessConfigDerivationService } = this.parts;
    const sources = stainlessImportSourceService.findSources(projectDirectory);
    if (sources === null) {
      return null;
    }
    const workspace = stainlessImportSourceService.readProjectWorkspace(sources, startDirectory);
    const primaryPath = this.resolvePrimaryConfig(sources, workspace, collector);
    if (primaryPath === null) {
      return null;
    }
    const moves = stainlessConfigDerivationService.planConfigMoves(
      [...new Set([primaryPath, ...sources.configPaths])],
      startDirectory,
      collector,
    );
    const imported = this.resolveImportedConfig(primaryPath, moves, collector);
    const { configPath, configText } = imported;
    const isConfigNamed = this.isConfigNamed(workspace, moves, configPath, projectDirectory);
    return {
      ...imported,
      moves,
      workspacePlan: this.parts.stainlessWorkspaceRewriteService.planWorkspace(
        {
          workspace: this.selectRewrittenWorkspace(workspace, moves, configText),
          startDirectory: projectDirectory,
          configPath,
          configText,
          isPointerWanted: isConfigNamed && workspace === null,
        },
        collector,
      ),
      supersededWorkspacePaths: sources.supersededWorkspacePaths,
      unnamedConfigPaths: isConfigNamed ? [] : moves.map((move) => move.destinationPath),
    };
  }

  /**
   * Resolves where the discovered config ends up, and its text there. One that keeps its name is the
   * user's: only a CLI that would stop its build is changed (R92).
   *
   * @param primaryPath - the config, absolute.
   * @param moves - the configs' renames.
   * @param collector - receives why a CLI is skipped.
   * @returns its path and text after the import, and whether the import skips its CLI.
   */
  private resolveImportedConfig(
    primaryPath: string,
    moves: readonly IStainlessConfigMove[],
    collector: DiagnosticCollector,
  ): Pick<IStainlessImportDraft, 'configPath' | 'configText' | 'isCliSkipped'> {
    const { newTargetSetupService } = this.parts;
    const move = moves.find(({ sourcePath }) => sourcePath === primaryPath);
    const sourceText = move?.sourceText ?? readFileSync(primaryPath, 'utf8');
    return {
      configPath: move?.destinationPath ?? primaryPath,
      configText: move?.text ?? newTargetSetupService.skipUnbuildableCli(sourceText, collector),
      isCliSkipped: newTargetSetupService.isCliUnbuildable(sourceText),
    };
  }

  /**
   * Lists the imported configs a later command has to name with `--config`: every one when there are
   * several and nothing names one, and a config of another folder's project.
   *
   * @param draft - the draft.
   * @param startDirectory - the directory the import runs in, absolute.
   * @param projectDirectory - where the Stainless project is, absolute.
   * @returns the configs, absolute; empty when discovery from the start directory finds the config.
   */
  private listUndiscoveredConfigs(
    draft: IStainlessImportDraft,
    startDirectory: string,
    projectDirectory: string,
  ): readonly string[] {
    const isFoundFromStart =
      projectDirectory === startDirectory ||
      draft.workspacePlan?.path === join(startDirectory, stainlexWorkspaceFileName);
    return isFoundFromStart || draft.unnamedConfigPaths.length > 0
      ? draft.unnamedConfigPaths
      : [draft.configPath];
  }

  /**
   * Picks the workspace file the import writes: a Stainless one always moves; the project's own
   * `.stainlex/workspace.json` is rewritten only when it names a config the import moves, so
   * discovery never follows a pointer to a file that is gone (design §4.2 step 5), or gives a target
   * 0.3 ignored no output path (R92).
   *
   * @param workspace - the workspace file read, or `null`.
   * @param moves - the configs' renames.
   * @param configText - the discovered config's text after the import.
   * @returns the file to move or rewrite, or `null` to leave any as it is.
   */
  private selectRewrittenWorkspace(
    workspace: IStainlessWorkspaceSource | null,
    moves: readonly IStainlessConfigMove[],
    configText: string,
  ): IStainlessWorkspaceSource | null {
    if (workspace === null) {
      return null;
    }
    const isStainlexFile =
      workspace.path === join(workspace.projectRoot, stainlexWorkspaceFileName);
    const isPointerMoved = moves.some((move) => move.sourcePath === workspace.pointedConfigPath);
    const isPathMissing =
      this.parts.newTargetSetupService.listTargetsWithoutPath(configText, workspace.content)
        .length > 0;
    return !isStainlexFile || isPointerMoved || isPathMissing ? workspace : null;
  }

  /**
   * Tells whether discovery can find the planned config, or a pointer may be written for it: true
   * unless several per-project configs were imported with no workspace file naming one (C2).
   *
   * @param workspace - the workspace file read, Stainless or stainlex, or `null`.
   * @param moves - the configs' renames.
   * @param configPath - the planned config.
   * @param projectDirectory - where the Stainless project is.
   * @returns whether the config is named.
   */
  private isConfigNamed(
    workspace: IStainlessWorkspaceSource | null,
    moves: readonly IStainlessConfigMove[],
    configPath: string,
    projectDirectory: string,
  ): boolean {
    return (
      workspace !== null ||
      moves.length <= 1 ||
      configPath === join(projectDirectory, stainlexConfigFileName)
    );
  }

  /**
   * Picks the config discovery must find after the import: the workspace pointer's, the
   * catalogue's first, or a `stainlex.yml` at the project root.
   *
   * A pointer naming a Stainless config that is gone, while its stainlex name exists, is a run
   * stopped part way through retiring the sources: the stainlex file is taken, so a re-run
   * finishes the import.
   *
   * @param sources - the files found.
   * @param workspace - the workspace file read, or `null`.
   * @param collector - where a missing config is reported.
   * @returns the config, absolute, or `null` when it does not exist (`Import/MissingValue`).
   */
  private resolvePrimaryConfig(
    sources: IStainlessImportSources,
    workspace: IStainlessWorkspaceSource | null,
    collector: DiagnosticCollector,
  ): string | null {
    const pointedPath = workspace?.pointedConfigPath ?? null;
    const candidate =
      pointedPath === null ? this.findScannedConfig(sources) : this.findPointedConfig(pointedPath);
    if (candidate !== null) {
      return candidate;
    }
    this.reportMissingConfig(sources, pointedPath, collector);
    return null;
  }

  /**
   * The config with no pointer: the catalogue's first, or a `stainlex.yml` at the project root.
   *
   * @param sources - the files found.
   * @returns the config, absolute, or `null` when there is none.
   */
  private findScannedConfig(sources: IStainlessImportSources): string | null {
    const rootConfigPath = join(sources.projectRoot, stainlexConfigFileName);
    return sources.configPaths[0] ?? (existsSync(rootConfigPath) ? rootConfigPath : null);
  }

  /**
   * The config a pointer names, or its stainlex name when a stopped run already moved it.
   *
   * @param pointedPath - the config the pointer names, absolute.
   * @returns the config, absolute, or `null` when neither exists.
   */
  private findPointedConfig(pointedPath: string): string | null {
    return existsSync(pointedPath)
      ? pointedPath
      : this.parts.stainlessFileScanService.findMovedConfig(pointedPath);
  }

  /**
   * Reports a config that cannot be found, as `Import/MissingValue`.
   *
   * @param sources - the files found.
   * @param pointedPath - the config the workspace pointer names, or `null` when it names none.
   * @param collector - the import's findings.
   */
  private reportMissingConfig(
    sources: IStainlessImportSources,
    pointedPath: string | null,
    collector: DiagnosticCollector,
  ): void {
    const missing =
      pointedPath === null
        ? 'no Stainless config was found'
        : `the stainless_config of the workspace file names ${toPosixPath(relative(sources.projectRoot, pointedPath))}, which does not exist`;
    collector.add({
      code: 'Import/MissingValue',
      severity: DiagnosticSeverity.error,
      message: `The Stainless project in ${toPosixPath(sources.projectRoot)} cannot be imported: ${missing}.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: 'Restore the config, or point stainless_config at it, then run the import again.',
    });
  }

  /**
   * Lists the files the import would write that already exist with other bytes (design §4.5).
   *
   * @param draft - the draft.
   * @returns the files, absolute; empty when every planned file is absent or already holds what the
   *   import derives, which is a fresh import or a half-finished one to finish.
   */
  private findDivergedPaths(draft: IStainlessImportDraft): readonly string[] {
    const plannedWrites = [
      ...draft.moves.map((move) => ({ path: move.destinationPath, text: move.text })),
      ...(draft.workspacePlan === null || draft.workspacePlan.isInPlace
        ? []
        : [draft.workspacePlan]),
    ];
    return plannedWrites
      .filter(({ path, text }) => existsSync(path) && !this.holdsText(path, text))
      .map(({ path }) => path);
  }

  /**
   * Reports `Migration/LeftoverStainlessFile`: the Stainless files are still here beside stainlex
   * files that differ from what they import to, so the import writes nothing (design §4.5).
   *
   * @param startDirectory - where files are shown from.
   * @param draft - the draft.
   * @param divergedPaths - the stainlex files that differ.
   * @param collector - the import's findings.
   */
  private reportLeftover(
    startDirectory: string,
    draft: IStainlessImportDraft,
    divergedPaths: readonly string[],
    collector: DiagnosticCollector,
  ): void {
    const show = (paths: readonly string[]): string =>
      paths.map((path) => toPosixPath(relative(startDirectory, path))).join(', ');
    const stainlessFiles = show(this.listRetiredPaths(draft));
    const stainlexFiles = show(divergedPaths);
    collector.add({
      code: 'Migration/LeftoverStainlessFile',
      severity: DiagnosticSeverity.error,
      message: `${stainlessFiles} is still here, but ${stainlexFiles} already holds something other than what it imports to. The stainlex file is the config and the Stainless file is ignored, so the import writes nothing.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: `Move any change you still need into ${stainlexFiles} and git rm ${stainlessFiles}; or delete ${stainlexFiles} and run stainlex init again.`,
      detail: divergedPaths
        .map((path) => `${toPosixPath(relative(startDirectory, path))} differs from the import`)
        .join('\n'),
    });
  }

  /**
   * Lists the Stainless files the import moves or removes.
   *
   * @param draft - the draft.
   * @returns the files, absolute.
   */
  private listRetiredPaths(draft: IStainlessImportDraft): readonly string[] {
    const workspaceSource = draft.workspacePlan?.sourcePath ?? null;
    return [
      ...draft.moves.map((move) => move.sourcePath),
      ...(workspaceSource === null ? [] : [workspaceSource]),
      ...draft.supersededWorkspacePaths,
    ];
  }

  /**
   * Turns a draft into the plan.
   *
   * @param draft - the draft.
   * @param checklist - the steps left to the user.
   * @returns the plan: the discovered config written first, then each config and the workspace
   *   file moved and rewritten, then the superseded workspace files removed.
   */
  private toPlan(
    draft: IStainlessImportDraft,
    checklist: readonly IImportChecklistItem[],
  ): IImportPlan {
    const { workspacePlan } = draft;
    return {
      configPath: draft.configPath,
      configText: this.toConfigText(draft),
      isCliSkipped: draft.isCliSkipped,
      workspaceFile: workspacePlan?.text ?? null,
      workspaceFilePath: workspacePlan?.path ?? null,
      fileChanges: [
        ...draft.moves.map((move) => this.toMoveChange(move)),
        ...this.toWorkspaceMoves(workspacePlan),
        ...draft.supersededWorkspacePaths.map((path) => ({
          kind: ImportFileChangeKind.remove,
          path,
          destination: null,
          text: null,
        })),
      ],
      checklist,
    };
  }

  /**
   * The text written to the planned config before the sources move.
   *
   * @param draft - the draft.
   * @returns the text, or `null` when the config already holds those bytes, as one that keeps its name
   *   does unless its CLI is skipped.
   */
  private toConfigText({ configPath, configText }: IStainlessImportDraft): string | null {
    return this.holdsText(configPath, configText) ? null : configText;
  }

  /**
   * Turns the workspace file's move into a file change.
   *
   * @param workspacePlan - the workspace file written, or `null`.
   * @returns the move, or none when no Stainless workspace file moves.
   */
  private toWorkspaceMoves(workspacePlan: IStainlessWorkspacePlan | null): IImportFileChange[] {
    const sourcePath = workspacePlan?.sourcePath ?? null;
    if (workspacePlan === null || sourcePath === null) {
      return [];
    }
    return [
      {
        kind: ImportFileChangeKind.move,
        path: sourcePath,
        destination: workspacePlan.path,
        text: workspacePlan.text,
      },
    ];
  }

  /**
   * Turns a config's rename into a file change.
   *
   * @param move - the rename.
   * @returns a move, carrying the new text unless the bytes are unchanged.
   */
  private toMoveChange(move: IStainlessConfigMove): IImportFileChange {
    return {
      kind: ImportFileChangeKind.move,
      path: move.sourcePath,
      destination: move.destinationPath,
      text: move.text === move.sourceText ? null : move.text,
    };
  }

  /**
   * Tells whether a file already holds exactly a text.
   *
   * @param path - the file.
   * @param text - the text.
   * @returns whether the file exists with those bytes.
   */
  private holdsText(path: string, text: string): boolean {
    return existsSync(path) && readFileSync(path, 'utf8') === text;
  }
}
