import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { stainlexDirectoryName, stainlexGitignoreText } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';

import { importBackupDirectory } from '../constants/import-working-tree.constant.js';
import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import { ImportApplyInterruptedException } from '../exceptions/import-apply-interrupted.exception.js';
import type { IImportApplyScope } from '../interfaces/i-import-apply-scope.js';
import type { IImportCreatedPaths } from '../interfaces/i-import-created-paths.js';
import type { IImportFileChange } from '../interfaces/i-import-file-change.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportPlanApplyRequest } from '../interfaces/i-import-plan-apply-request.js';
import type { IImportPlanApplyResult } from '../interfaces/i-import-plan-apply-result.js';
import type { IImportUndo } from '../interfaces/i-import-undo.js';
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
 * - The sources are moved and removed only when the import has no Error or Fatal.
 * - A write, move or removal that fails part way raises `ImportApplyInterruptedException`, carrying
 *   the undo of what was changed, so the CLI still prints it. A process killed outright prints
 *   nothing: killed between a `git mv` and the rewrite of its destination, it leaves the destination
 *   holding the source's bytes with the rename staged. No byte is lost (`HEAD` holds them), and
 *   `git restore --staged --worktree` of the two paths puts them back.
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
   * @param request - the plan, the start directory, `--allow-dirty` and the import's findings.
   * @returns whether the sources were retired, and the undo.
   * @throws ImportWorkingTreeUnsafeException when the tree is not safe and `--allow-dirty` was not passed;
   *   nothing has been changed then.
   * @throws ImportApplyInterruptedException when a write, move or removal fails after files were
   *   changed; it carries the undo of what was changed.
   */
  async apply(request: IImportPlanApplyRequest): Promise<IImportPlanApplyResult> {
    const scope = await this.workingTreeGuardService.check(request);
    const created: IImportCreatedPaths = { files: [], directories: [] };
    const isRetiring = !this.hasErrorOrFatal(request.collector);
    try {
      await this.changeFiles(request.plan, scope, created, isRetiring);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new ImportApplyInterruptedException(
        reason,
        this.buildUndo(scope, created),
        scope.isDirtyAllowed,
      );
    }
    return { isSourceRetired: isRetiring, undo: this.buildUndo(scope, created) };
  }

  /**
   * Backs up under `--allow-dirty`, writes, and retires the sources when the import may.
   *
   * @param plan - the plan.
   * @param scope - the guarded scope.
   * @param created - what the apply has created, extended here as it goes, so an interrupted run's
   *   undo covers it.
   * @param isRetiring - whether the sources are moved and removed (no Error or Fatal).
   */
  private async changeFiles(
    plan: IImportPlan,
    scope: IImportApplyScope,
    created: IImportCreatedPaths,
    isRetiring: boolean,
  ): Promise<void> {
    if (scope.isDirtyAllowed && scope.touchedPaths.length > 0) {
      this.writeGitignore(join(scope.rootDirectory, dirname(importBackupDirectory)), created);
      created.directories.push(...(await this.importFileMoverService.backUp(scope)));
    }
    for (const write of this.listWrites(plan)) {
      this.writeFile(write.path, write.text ?? '', created);
    }
    if (isRetiring) {
      await this.retireSources(scope, plan.fileChanges, created);
    }
  }

  /**
   * Tells whether the import's findings hold an Error or a Fatal, either of which keeps the sources,
   * as core's commands count failures.
   *
   * @param collector - the import's findings.
   * @returns whether any finding is an Error or a Fatal.
   */
  private hasErrorOrFatal(collector: DiagnosticCollector): boolean {
    return collector
      .list()
      .some(
        (finding) =>
          finding.severity === DiagnosticSeverity.error ||
          finding.severity === DiagnosticSeverity.fatal,
      );
  }

  /**
   * Builds the undo of what the apply has changed so far.
   *
   * @param scope - the guarded scope.
   * @param created - what the apply has created.
   * @returns the undo.
   */
  private buildUndo(scope: IImportApplyScope, created: IImportCreatedPaths): IImportUndo {
    return this.importFileMoverService.buildUndo({
      scope,
      createdFiles: created.files,
      createdDirectories: created.directories,
    });
  }

  /**
   * Lists the files written before any source moves: the config, the workspace file and its
   * folder's `.gitignore`, and the plan's writes, without those that already hold their text.
   *
   * @param plan - the plan.
   * @returns the writes, in that order.
   */
  listWrites(plan: IImportPlan): readonly IPlannedFileWrite[] {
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
    return writes.filter(({ path, text }) => !this.holdsText(path, text ?? ''));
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
      basename(folder) === stainlexDirectoryName && !existsSync(gitignorePath);
    return [
      ...(isGitignoreMissing ? [{ path: gitignorePath, text: stainlexGitignoreText }] : []),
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
   * Writes `.stainlex/.gitignore` when the folder has none, before `--allow-dirty` backs files up into it.
   *
   * @param folder - the `.stainlex/` folder, absolute.
   * @param created - what the apply has created, extended here.
   */
  private writeGitignore(folder: string, created: IImportCreatedPaths): void {
    const path = join(folder, '.gitignore');
    if (!existsSync(path)) {
      this.writeFile(path, stainlexGitignoreText, created);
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
    if (this.holdsText(path, text)) {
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

  /** Whether a file is there and holds exactly the text. */
  private holdsText(path: string, text: string): boolean {
    return existsSync(path) && readFileSync(path, 'utf8') === text;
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
