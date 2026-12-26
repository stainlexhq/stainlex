import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { GitRepositoryService } from '@stainlex/repo';
import { afterAll, describe, expect, it } from 'vitest';

import { UndoShellKind } from '../enums/undo-shell-kind.enum.js';
import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import { ImportUnsafeFileReason } from '../enums/import-unsafe-file-reason.enum.js';
import { ImportBackupExistsException } from '../exceptions/import-backup-exists.exception.js';
import { ImportWritePathIsDirectoryException } from '../exceptions/import-write-path-is-directory.exception.js';
import { ImportWorkingTreeUnsafeException } from '../exceptions/import-working-tree-unsafe.exception.js';
import type { IImportApplyScope } from '../interfaces/i-import-apply-scope.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import { gitExecutable, SpawnProcessRunner } from './git-process-runner.spec-support.js';
import { ImportFileMoverService } from './import-file-mover.service.js';
import {
  createScriptedRepository,
  git,
  gitAsUser,
  runUndo,
  snapshotTree,
  writeFiles,
} from './import-working-tree.spec-support.js';
import { PosixUndoShell } from './posix.undo-shell.js';
import { WorkingTreeGuardService } from './working-tree-guard.service.js';

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-working-tree-guard-'));
const gitRepositoryService = new GitRepositoryService(new SpawnProcessRunner(), gitExecutable);
const guard = new WorkingTreeGuardService(gitRepositoryService);
const mover = new ImportFileMoverService(gitRepositoryService, new PosixUndoShell());

/** The config's body, long enough that git finds the rename by content, as with a real config. */
const configBody = [
  'organization:',
  '  name: acme',
  '  docs: https://docs.example.invalid',
  'targets:',
  '  typescript:',
  '    package_name: acme',
  '    production_repo: acme/acme-node',
  'resources:',
  '  pets:',
  '    methods:',
  '      list: get /pets',
  '      retrieve: get /pets/{petId}',
  '',
].join('\n');
const stainlessConfig = `# yaml-language-server: $schema=stainless\n${configBody}`;
const stainlexConfig = `# yaml-language-server: $schema=stainlex\n${configBody}`;
const workspaceFile = '{\n  "stainless_config": "../stainless.yml"\n}\n';
/** The retired file's name holds a space and a quote, so the printed undo's quoting is exercised. */
const retiredFileName = "it's a stainless-workspace.json";
let directoryCount = 0;

/** A fresh, empty directory under the scratch directory. */
function freshDirectory(): string {
  directoryCount += 1;
  return resolve(scratchDirectory, `case-${String(directoryCount)}`);
}

/** A repository holding a Stainless config, a workspace file and an extra file to retire. */
function createStainlessRepository(): string {
  return createScriptedRepository(freshDirectory(), [
    ['stainless.yml', stainlessConfig],
    ['.stainless/workspace.json', workspaceFile],
    [retiredFileName, '{}\n'],
    ['src/keep.ts', 'export {};\n'],
  ]);
}

/** The Stainless import's shape: two moves (one rewritten) and one remove. */
function stainlessPlan(root: string): IImportPlan {
  return {
    configPath: join(root, 'stainlex.yml'),
    configText: stainlexConfig,
    workspaceFile: null,
    workspaceFilePath: null,
    fileChanges: [
      {
        kind: ImportFileChangeKind.move,
        path: join(root, 'stainless.yml'),
        destination: join(root, 'stainlex.yml'),
        text: stainlexConfig,
      },
      {
        kind: ImportFileChangeKind.move,
        path: join(root, '.stainless/workspace.json'),
        destination: join(root, '.stainlex/workspace.json'),
        text: null,
      },
      {
        kind: ImportFileChangeKind.remove,
        path: join(root, retiredFileName),
        destination: null,
        text: null,
      },
    ],
    checklist: [],
  };
}

/**
 * Applies a Stainless plan the way task 1510's apply step does, through the mover, and returns its undo.
 *
 * @param scope - the guarded scope.
 * @returns the undo.
 */
async function applyStainlessPlan(scope: IImportApplyScope): Promise<readonly string[]> {
  const root = scope.rootDirectory;
  const createdDirectories = scope.isDirtyAllowed ? [...(await mover.backUp(scope))] : [];
  writeFileSync(join(root, 'stainlex.yml'), stainlexConfig);
  await mover.move(scope, join(root, 'stainless.yml'), join(root, 'stainlex.yml'));
  writeFileSync(join(root, 'stainlex.yml'), stainlexConfig);
  createdDirectories.push(
    ...(await mover.move(
      scope,
      join(root, '.stainless/workspace.json'),
      join(root, '.stainlex/workspace.json'),
    )),
  );
  await mover.remove(scope, join(root, retiredFileName));
  return mover.buildUndo({
    scope,
    createdFiles: [join(root, 'stainlex.yml'), join(root, '.stainlex/workspace.json')],
    createdDirectories: [...new Set(createdDirectories)],
  }).commands;
}

describe('WorkingTreeGuardService', () => {
  afterAll(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('refuses a modified stainless.yml without --allow-dirty', async () => {
    const root = createStainlessRepository();
    writeFileSync(join(root, 'stainless.yml'), `${stainlessConfig}# edited\n`);

    const check = guard.check({
      startDirectory: root,
      plan: stainlessPlan(root),
      isDirtyAllowed: false,
    });

    await expect(check).rejects.toThrow(ImportWorkingTreeUnsafeException);
    await expect(check).rejects.toMatchObject({
      exitCode: 2,
      unsafeFiles: [{ path: 'stainless.yml', reason: ImportUnsafeFileReason.modified }],
      message: expect.stringContaining('stainless.yml (modified)') as string,
    });
  });

  it('refuses an untracked file the plan removes', async () => {
    const root = createStainlessRepository();
    writeFiles(root, [['openapi.stainless.yml', 'a: 1\n']]);
    const plan: IImportPlan = {
      ...stainlessPlan(root),
      fileChanges: [
        {
          kind: ImportFileChangeKind.remove,
          path: join(root, 'openapi.stainless.yml'),
          destination: null,
          text: null,
        },
      ],
    };

    await expect(
      guard.check({ startDirectory: root, plan, isDirtyAllowed: false }),
    ).rejects.toMatchObject({
      unsafeFiles: [{ path: 'openapi.stainless.yml', reason: ImportUnsafeFileReason.untracked }],
    });
  });

  it('refuses a staged stainless.yml', async () => {
    const root = createStainlessRepository();
    writeFileSync(join(root, 'stainless.yml'), `${stainlessConfig}# staged\n`);
    git(root, 'add', 'stainless.yml');

    await expect(
      guard.check({ startDirectory: root, plan: stainlessPlan(root), isDirtyAllowed: false }),
    ).rejects.toMatchObject({
      unsafeFiles: [{ path: 'stainless.yml', reason: ImportUnsafeFileReason.staged }],
    });
  });

  it('refuses a directory outside a git work tree, naming its files', async () => {
    const root = freshDirectory();
    writeFiles(root, [
      ['stainless.yml', stainlessConfig],
      ['.stainless/workspace.json', workspaceFile],
      [retiredFileName, '{}\n'],
    ]);

    await expect(
      guard.check({ startDirectory: root, plan: stainlessPlan(root), isDirtyAllowed: false }),
    ).rejects.toMatchObject({
      isInWorkTree: false,
      message: expect.stringContaining('not in a git working tree') as string,
    });
  });

  it('passes a clean tracked tree, and a file already holding the planned bytes is not touched', async () => {
    const root = createStainlessRepository();
    writeFileSync(join(root, 'stainlex.yml'), stainlexConfig);

    const scope = await guard.check({
      startDirectory: join(root, 'src'),
      plan: stainlessPlan(root),
      isDirtyAllowed: false,
    });

    expect(scope.rootDirectory).toBe(root);
    expect(scope.touchedPaths).toEqual([
      join(root, 'stainless.yml'),
      join(root, '.stainless/workspace.json'),
      join(root, retiredFileName),
    ]);
    expect(scope.trackedPaths).toEqual(scope.touchedPaths);
  });

  it('backs up and renames outside a git work tree with --allow-dirty', async () => {
    const root = freshDirectory();
    writeFiles(root, [
      ['stainless.yml', stainlessConfig],
      ['.stainless/workspace.json', workspaceFile],
      [retiredFileName, '{}\n'],
    ]);

    const scope = await guard.check({
      startDirectory: root,
      plan: stainlessPlan(root),
      isDirtyAllowed: true,
    });
    await applyStainlessPlan(scope);

    expect(scope.isInWorkTree).toBe(false);
    expect(readFileSync(join(root, '.stainlex/backup/stainless.yml'), 'utf8')).toBe(
      stainlessConfig,
    );
    expect(readFileSync(join(root, '.stainlex/backup', retiredFileName), 'utf8')).toBe('{}\n');
    expect(readFileSync(join(root, '.stainlex/workspace.json'), 'utf8')).toBe(workspaceFile);
    expect(existsSync(join(root, 'stainless.yml'))).toBe(false);
    expect(existsSync(join(root, retiredFileName))).toBe(false);
  });

  it('moves with git mv so history follows', async () => {
    const root = createStainlessRepository();
    const scope = await guard.check({
      startDirectory: root,
      plan: stainlessPlan(root),
      isDirtyAllowed: false,
    });

    await applyStainlessPlan(scope);
    git(root, 'add', 'stainlex.yml');
    git(root, 'commit', '--quiet', '-m', 'Move to stainlex.yml');

    expect(git(root, 'log', '--follow', '--format=%s', '--', 'stainlex.yml').split('\n')).toEqual([
      'Move to stainlex.yml',
      'Stainless config',
    ]);
  });

  it('the printed undo command restores the pre-import tree byte for byte', async () => {
    const root = createStainlessRepository();
    const treeBefore = snapshotTree(root);
    const statusBefore = git(root, 'status', '--porcelain');
    const scope = await guard.check({
      startDirectory: root,
      plan: stainlessPlan(root),
      isDirtyAllowed: false,
    });

    runUndo({
      shell: UndoShellKind.posix,
      directory: root,
      commands: await applyStainlessPlan(scope),
    });

    expect(snapshotTree(root)).toEqual(treeBefore);
    expect(git(root, 'status', '--porcelain')).toBe(statusBefore);
  });

  it('the printed undo command restores a CRLF checkout byte for byte under core.autocrlf=true', async () => {
    const root = createStainlessRepository();
    git(root, 'config', 'core.autocrlf', 'true');
    rmSync(join(root, 'stainless.yml'));
    rmSync(join(root, '.stainless/workspace.json'));
    rmSync(join(root, retiredFileName));
    gitAsUser(root, 'checkout', '--', '.');
    // Past git's racy window, so the refreshed index trusts the files' stat as the user's would.
    await new Promise((resolveWait) => setTimeout(resolveWait, 1500));
    gitAsUser(root, 'update-index', '--refresh');
    const treeBefore = snapshotTree(root);
    expect(readFileSync(join(root, 'stainless.yml'), 'utf8')).toContain('\r\n');
    const scope = await guard.check({
      startDirectory: root,
      plan: stainlessPlan(root),
      isDirtyAllowed: false,
    });

    runUndo({
      shell: UndoShellKind.posix,
      directory: root,
      commands: await applyStainlessPlan(scope),
    });

    expect(snapshotTree(root)).toEqual(treeBefore);
  });

  it('the printed undo command restores a plain directory byte for byte under --allow-dirty', async () => {
    const root = freshDirectory();
    writeFiles(root, [
      ['stainless.yml', stainlessConfig],
      ['.stainless/workspace.json', workspaceFile],
      [retiredFileName, '{}\n'],
    ]);
    const treeBefore = snapshotTree(root);
    const scope = await guard.check({
      startDirectory: root,
      plan: stainlessPlan(root),
      isDirtyAllowed: true,
    });

    runUndo({
      shell: UndoShellKind.posix,
      directory: root,
      commands: await applyStainlessPlan(scope),
    });

    expect(snapshotTree(root)).toEqual(treeBefore);
  });

  it('the printed undo command restores a dirty tree byte for byte under --allow-dirty', async () => {
    const root = createStainlessRepository();
    writeFileSync(join(root, 'stainless.yml'), `${stainlessConfig}# edited\n`);
    mkdirSync(join(root, 'notes'));
    const treeBefore = snapshotTree(root);
    const scope = await guard.check({
      startDirectory: root,
      plan: stainlessPlan(root),
      isDirtyAllowed: true,
    });

    runUndo({
      shell: UndoShellKind.posix,
      directory: root,
      commands: await applyStainlessPlan(scope),
    });

    expect(snapshotTree(root)).toEqual(treeBefore);
    expect(git(root, 'status', '--porcelain')).toBe('M stainless.yml');
  });

  it('the printed undo command keeps a staged version under --allow-dirty', async () => {
    const root = createStainlessRepository();
    writeFileSync(join(root, 'stainless.yml'), `${stainlessConfig}# staged\n`);
    git(root, 'add', 'stainless.yml');
    writeFileSync(join(root, 'stainless.yml'), `${stainlessConfig}# staged\n# then edited\n`);
    const treeBefore = snapshotTree(root);
    const scope = await guard.check({
      startDirectory: root,
      plan: stainlessPlan(root),
      isDirtyAllowed: true,
    });

    runUndo({
      shell: UndoShellKind.posix,
      directory: root,
      commands: await applyStainlessPlan(scope),
    });

    expect(snapshotTree(root)).toEqual(treeBefore);
    expect(git(root, 'status', '--porcelain')).toBe('MM stainless.yml');
    expect(git(root, 'show', ':stainless.yml')).toBe(`${stainlessConfig}# staged`);
  });

  it('refuses --allow-dirty when an earlier backup exists', async () => {
    const root = createStainlessRepository();
    writeFiles(root, [['.stainlex/backup/stainless.yml', "the user's only copy\n"]]);

    await expect(
      guard.check({ startDirectory: root, plan: stainlessPlan(root), isDirtyAllowed: true }),
    ).rejects.toThrow(ImportBackupExistsException);
    await expect(
      guard.check({ startDirectory: root, plan: stainlessPlan(root), isDirtyAllowed: true }),
    ).rejects.toThrow('run the undo it printed first');
    expect(readFileSync(join(root, '.stainlex/backup/stainless.yml'), 'utf8')).toBe(
      "the user's only copy\n",
    );
  });

  it('an --allow-dirty undo that backed nothing up leaves an earlier backup alone', async () => {
    const root = createStainlessRepository();
    writeFiles(root, [['.stainlex/backup/old.yml', 'kept\n']]);
    const plan: IImportPlan = { ...stainlessPlan(root), fileChanges: [] };
    const scope = await guard.check({ startDirectory: root, plan, isDirtyAllowed: true });

    const { commands } = mover.buildUndo({ scope, createdFiles: [], createdDirectories: [] });

    expect(commands.join('\n')).not.toContain('backup');
  });

  it('refuses a directory where the plan writes a file, even with --allow-dirty', async () => {
    const root = createStainlessRepository();
    mkdirSync(join(root, 'stainlex.yml'));

    await expect(
      guard.check({ startDirectory: root, plan: stainlessPlan(root), isDirtyAllowed: true }),
    ).rejects.toThrow(ImportWritePathIsDirectoryException);
  });

  it('checks and undoes a start directory reached through a symlink', async () => {
    const root = createStainlessRepository();
    const link = freshDirectory();
    symlinkSync(root, link, 'junction');
    const treeBefore = snapshotTree(root);

    const scope = await guard.check({
      startDirectory: link,
      plan: stainlessPlan(link),
      isDirtyAllowed: false,
    });
    runUndo({
      shell: UndoShellKind.posix,
      directory: scope.rootDirectory,
      commands: await applyStainlessPlan(scope),
    });

    expect(scope.rootDirectory).toBe(link);
    expect(scope.trackedPaths).toEqual(scope.touchedPaths);
    expect(snapshotTree(root)).toEqual(treeBefore);
  });
});
