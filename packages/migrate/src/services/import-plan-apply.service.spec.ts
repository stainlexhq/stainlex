import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { GitRepositoryService } from '@stainlex/repo';
import { afterAll, describe, expect, it } from 'vitest';

import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';
import { ImportFileMoverService } from './import-file-mover.service.js';
import { ImportPlanApplyService } from './import-plan-apply.service.js';
import {
  createScriptedRepository,
  git,
  runUndo,
  snapshotTree,
  writeFiles,
} from './import-working-tree.spec-support.js';
import { WorkingTreeGuardService } from './working-tree-guard.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-import-plan-apply-'));
const gitRepositoryService = new GitRepositoryService(new SpawnProcessRunner(), gitExecutable);
const guard = new WorkingTreeGuardService(gitRepositoryService);
const mover = new ImportFileMoverService(gitRepositoryService);
const applyService = new ImportPlanApplyService(guard, mover);

const stainlessConfig = '# yaml-language-server: $schema=stainless\norganization:\n  name: acme\n';
const stainlexConfig = '# yaml-language-server: $schema=stainlex\norganization:\n  name: acme\n';
const workspaceFile = '{\n  "stainless_config": "../stainlex.yml"\n}\n';
let directoryCount = 0;

/** Moves fail, standing in for a crash after the writes. */
class CrashingMover extends ImportFileMoverService {
  override move(): Promise<readonly string[]> {
    return Promise.reject(new Error('crashed after the writes'));
  }
}

/** A repository holding a Stainless config and its dot-folder workspace file. */
function createStainlessRepository(): string {
  directoryCount += 1;
  return createScriptedRepository(resolve(scratchDirectory, `case-${String(directoryCount)}`), [
    ['stainless.yml', stainlessConfig],
    ['.stainless/workspace.json', '{\n  "stainless_config": "../stainless.yml"\n}\n'],
  ]);
}

/** The Stainless import's shape: write `stainlex.yml` and the workspace file, move one, remove one. */
function stainlessPlan(root: string): IImportPlan {
  return {
    configPath: join(root, 'stainlex.yml'),
    configText: stainlexConfig,
    workspaceFile,
    workspaceFilePath: join(root, '.stainlex/workspace.json'),
    fileChanges: [
      {
        kind: ImportFileChangeKind.move,
        path: join(root, 'stainless.yml'),
        destination: join(root, 'stainlex.yml'),
        text: stainlexConfig,
      },
      {
        kind: ImportFileChangeKind.remove,
        path: join(root, '.stainless/workspace.json'),
        destination: null,
        text: null,
      },
    ],
    checklist: [],
  };
}

/** A collector, holding one Error when asked. */
function collector(hasError: boolean): DiagnosticCollector {
  const findings = new DiagnosticCollector(diagnosticCatalogue);
  if (hasError) {
    findings.add({
      code: 'Import/MissingValue',
      severity: DiagnosticSeverity.error,
      message: 'organization.name is missing.',
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: 'Add organization.name.',
    });
  }
  return findings;
}

describe('ImportPlanApplyService', () => {
  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('writes, then moves with git mv, then removes, and writes .stainlex/.gitignore', async () => {
    const root = createStainlessRepository();

    const result = await applyService.apply({
      startDirectory: root,
      plan: stainlessPlan(root),
      isForced: false,
      collector: collector(false),
    });

    expect(result.isSourceRetired).toBe(true);
    expect(readFileSync(join(root, 'stainlex.yml'), 'utf8')).toBe(stainlexConfig);
    expect(readFileSync(join(root, '.stainlex/workspace.json'), 'utf8')).toBe(workspaceFile);
    expect(readFileSync(join(root, '.stainlex/.gitignore'), 'utf8')).toBe(
      '*\n!.gitignore\n!workspace.json\n',
    );
    expect(git(root, 'status', '--porcelain', '--untracked-files=all').split('\n')).toEqual([
      'D  .stainless/workspace.json',
      'RM stainless.yml -> stainlex.yml',
      '?? .stainlex/.gitignore',
      '?? .stainlex/workspace.json',
    ]);
  });

  it('keeps the sources when the import has an Error', async () => {
    const root = createStainlessRepository();

    const result = await applyService.apply({
      startDirectory: root,
      plan: stainlessPlan(root),
      isForced: false,
      collector: collector(true),
    });

    expect(result.isSourceRetired).toBe(false);
    expect(readFileSync(join(root, 'stainlex.yml'), 'utf8')).toBe(stainlexConfig);
    expect(readFileSync(join(root, 'stainless.yml'), 'utf8')).toBe(stainlessConfig);
    expect(existsSync(join(root, '.stainless/workspace.json'))).toBe(true);
  });

  it('leaves a state a re-run finishes when it stops after the writes', async () => {
    const root = createStainlessRepository();
    const crashing = new ImportPlanApplyService(guard, new CrashingMover(gitRepositoryService));
    const request = {
      startDirectory: root,
      plan: stainlessPlan(root),
      isForced: false,
      collector: collector(false),
    };

    await expect(crashing.apply(request)).rejects.toThrow('crashed after the writes');
    expect(readFileSync(join(root, 'stainlex.yml'), 'utf8')).toBe(stainlexConfig);
    expect(readFileSync(join(root, 'stainless.yml'), 'utf8')).toBe(stainlessConfig);

    const result = await applyService.apply(request);

    expect(result.isSourceRetired).toBe(true);
    expect(existsSync(join(root, 'stainless.yml'))).toBe(false);
    expect(readFileSync(join(root, 'stainlex.yml'), 'utf8')).toBe(stainlexConfig);
  });

  it('the printed undo command restores the pre-import tree byte for byte', async () => {
    const root = createStainlessRepository();
    const treeBefore = snapshotTree(root);

    const { undo } = await applyService.apply({
      startDirectory: root,
      plan: stainlessPlan(root),
      isForced: false,
      collector: collector(false),
    });
    runUndo(undo);

    expect(snapshotTree(root)).toEqual(treeBefore);
    expect(git(root, 'status', '--porcelain')).toBe('');
  });

  it('backs up under --force, ignored by .stainlex/.gitignore, and the undo restores a dirty tree', async () => {
    const root = createStainlessRepository();
    writeFiles(root, [['stainless.yml', `${stainlessConfig}# edited\n`]]);
    const treeBefore = snapshotTree(root);

    const { undo } = await applyService.apply({
      startDirectory: root,
      plan: stainlessPlan(root),
      isForced: true,
      collector: collector(false),
    });

    expect(readFileSync(join(root, '.stainlex/backup/stainless.yml'), 'utf8')).toBe(
      `${stainlessConfig}# edited\n`,
    );
    expect(git(root, 'status', '--porcelain', '--untracked-files=all')).not.toContain('backup');
    runUndo(undo);
    expect(snapshotTree(root)).toEqual(treeBefore);
  });

  it('applies a guarded scope only once the guard passes', async () => {
    const root = createStainlessRepository();
    writeFiles(root, [['stainless.yml', `${stainlessConfig}# edited\n`]]);
    const treeBefore = snapshotTree(root);

    await expect(
      applyService.apply({
        startDirectory: root,
        plan: stainlessPlan(root),
        isForced: false,
        collector: collector(false),
      }),
    ).rejects.toMatchObject({ exitCode: 2 });
    expect(snapshotTree(root)).toEqual(treeBefore);
  });
});
