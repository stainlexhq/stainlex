import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { DiagnosticSeverity } from '@stainlex/diagnostics';

import {
  stainlexFolderGitignore,
  stainlexFolderName,
} from '../constants/stainlex-folder.constant.js';
import { importBackupDirectory } from '../constants/import-working-tree.constant.js';
import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import type { IImportApplyScope } from '../interfaces/i-import-apply-scope.js';
import type { IImportCreatedPaths } from '../interfaces/i-import-created-paths.js';
import type { IImportFileChange } from '../interfaces/i-import-file-change.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportPlanApplyRequest } from '../interfaces/i-import-plan-apply-request.js';
import type { IImportPlanApplyResult } from '../interfaces/i-import-plan-apply-result.js';
import type { IPlannedFileWrite } from '../interfaces/i-planned-file-write.js';
import type { ImportFileMoverService } from './import-file-mover.service.js';
import type { WorkingTreeGuardService } from './working-tree-guard.service.js';

/**
 * Applies an import plan to the working tree (M19 design §4.2 step 6, §3.3, D189): guard, then
 * write, then move, then remove.
 *
 * @remarks
 * - The order is what makes a stopped run resumable (design §4.5). Every new file is written first,
 *   atomically, while the sources are still in place; a run stopped after the writes, or one whose
 *   import had an Error, leaves the sources beside an up-to-date `stainlex.yml`, which a re-run
 *   derives again, finds equal, and finishes.
 * - The sources are moved and removed only when the import has no Error.
 * - A write whose file already holds the planned bytes is skipped, so a re-run changes nothing it
 *   need not, and the guard does not count the file as touched.
 * - No record file is written (D189 as revised): the undo is printed, and git holds the old bytes.
 */
export class ImportPlanApplyService {
  /**
   * @param workingTreeGuardService - refuses a tree git cannot restore.
   * @param importFileMoverService - backs up, moves and removes, and builds the undo.
   */
  constructor(
    private readonly workingTreeGuardService: WorkingTreeGuardService,
    private readonly importFileMoverService: ImportFileMoverService,
  ) {}

  /**
   * Applies a plan.
   *
   * @param request - the plan, the start directory, `--force` and the import's findings.
   * @returns whether the sources were retired, and the undo.
   * @throws ImportWorkingTreeUnsafeException when the tree is not safe and `--force` was not passed;
   *   nothing has been changed then.
   */
  async apply(request: IImportPlanApplyRequest): Promise<IImportPlanApplyResult> {
    const scope = await this.workingTreeGuardService.check(request);
    const created: IImportCreatedPaths = { files: [], directories: [] };
    if (scope.isForced && scope.touchedPaths.length > 0) {
      this.writeGitignore(join(scope.rootDirectory, dirname(importBackupDirectory)), created);
      created.directories.push(...(await this.importFileMoverService.backUp(scope)));
    }
    for (const write of this.listWrites(request.plan)) {
      this.writeFile(write.path, write.text ?? '', created);
    }
    const hasError = request.collector
      .list()
      .some((finding) => finding.severity === DiagnosticSeverity.error);
    if (!hasError) {
      await this.retireSources(scope, request.plan.fileChanges, created);
    }
    return {
      isSourceRetired: !hasError,
      undo: this.importFileMoverService.buildUndo({
        scope,
        createdFiles: created.files,
        createdDirectories: created.directories,
      }),
    };
  }

  /**
   * Lists the files written before any source moves: the config, the workspace file and its
   * folder's `.gitignore`, and the plan's writes.
   *
   * @param plan - the plan.
   * @returns the writes, in that order.
   */
  private listWrites(plan: IImportPlan): readonly IPlannedFileWrite[] {
    const writes: IPlannedFileWrite[] = [];
    if (plan.configText !== null) {
      writes.push({ path: plan.configPath, text: plan.configText });
    }
    writes.push(...this.listWorkspaceWrites(plan));
    for (const change of plan.fileChanges) {
      if (change.kind === ImportFileChangeKind.write && change.text !== null) {
        writes.push({ path: change.path, text: change.text });
      }
    }
    return writes;
  }

  /**
   * Lists the workspace file's write, preceded by its folder's `.gitignore` when the folder is
   * `.stainlex/` and has none (design §2.3a).
   *
   * @param plan - the plan.
   * @returns the writes; none when the plan writes no workspace file.
   */
  private listWorkspaceWrites(plan: IImportPlan): readonly IPlannedFileWrite[] {
    if (plan.workspaceFilePath === null || plan.workspaceFile === null) {
      return [];
    }
    const folder = dirname(plan.workspaceFilePath);
    const gitignorePath = join(folder, '.gitignore');
    const isGitignoreMissing =
      basename(folder) === stainlexFolderName && !existsSync(gitignorePath);
    return [
      ...(isGitignoreMissing ? [{ path: gitignorePath, text: stainlexFolderGitignore }] : []),
      { path: plan.workspaceFilePath, text: plan.workspaceFile },
    ];
  }

  /**
   * Moves, then removes, the plan's sources; a moved file the plan rewrites gets its new text after
   * the move, so git records a rename.
   *
   * @param scope - the guarded scope.
   * @param changes - the plan's file changes.
   * @param created - what the apply has created, extended here.
   */
  private async retireSources(
    scope: IImportApplyScope,
    changes: readonly IImportFileChange[],
    created: IImportCreatedPaths,
  ): Promise<void> {
    for (const change of changes) {
      if (change.kind === ImportFileChangeKind.move && change.destination !== null) {
        this.recordIfNew(change.destination, created);
        created.directories.push(
          ...(await this.importFileMoverService.move(scope, change.path, change.destination)),
        );
        if (change.text !== null) {
          this.writeFile(change.destination, change.text, created);
        }
      }
    }
    for (const change of changes) {
      if (change.kind === ImportFileChangeKind.remove) {
        await this.importFileMoverService.remove(scope, change.path);
      }
    }
  }

  /**
   * Writes `.stainlex/.gitignore` when the folder has none, before `--force` backs files up into it.
   *
   * @param folder - the `.stainlex/` folder, absolute.
   * @param created - what the apply has created, extended here.
   */
  private writeGitignore(folder: string, created: IImportCreatedPaths): void {
    const path = join(folder, '.gitignore');
    if (!existsSync(path)) {
      this.writeFile(path, stainlexFolderGitignore, created);
    }
  }

  /**
   * Writes a file atomically: a temporary file in its directory, renamed over it, so a kill never
   * leaves it cut short (core's `AtomicFileService` pattern). A file already holding the text is
   * left alone.
   *
   * @param path - the file, absolute.
   * @param text - its text.
   * @param created - what the apply has created, extended here.
   */
  private writeFile(path: string, text: string, created: IImportCreatedPaths): void {
    if (existsSync(path) && readFileSync(path, 'utf8') === text) {
      return;
    }
    this.recordIfNew(path, created);
    created.directories.push(...this.importFileMoverService.createParentDirectories(path));
    const temporaryPath = join(dirname(path), `.${basename(path)}.stainlex.tmp`);
    try {
      writeFileSync(temporaryPath, text);
      renameSync(temporaryPath, path);
    } finally {
      rmSync(temporaryPath, { force: true });
    }
  }

  /**
   * Records a file as created when nothing is at its path yet.
   *
   * @param path - the file, absolute.
   * @param created - what the apply has created, extended here.
   */
  private recordIfNew(path: string, created: IImportCreatedPaths): void {
    if (!existsSync(path) && !created.files.includes(path)) {
      created.files.push(path);
    }
  }
}
