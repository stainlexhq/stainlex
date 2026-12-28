import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import { expect } from 'vitest';

import type { IImportUndo } from '../interfaces/i-import-undo.js';
import { gitExecutable } from './git-process-runner.spec-support.js';

/** The fixed identity a scripted repository commits with. */
const scriptIdentity: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'customer',
  GIT_AUTHOR_EMAIL: 'customer@example.invalid',
  GIT_COMMITTER_NAME: 'customer',
  GIT_COMMITTER_EMAIL: 'customer@example.invalid',
};

/**
 * Runs one setup git command in a scripted repository, isolated, line endings kept as written.
 *
 * @param repositoryPath - the repository.
 * @param gitArguments - the subcommand and its arguments.
 * @returns stdout, trimmed.
 */
export function git(repositoryPath: string, ...gitArguments: string[]): string {
  const child = spawnSync(
    gitExecutable,
    ['-c', 'core.autocrlf=false', '-C', repositoryPath, ...gitArguments],
    { encoding: 'utf8', env: scriptIdentity },
  );
  expect(child.status, `git ${gitArguments.join(' ')}: ${child.stderr}`).toBe(0);
  return child.stdout.trim();
}

/**
 * Runs one git command with the repository's own config, as the user's git would: no
 * `core.autocrlf` pin on the command line, so a repository's local setting applies.
 *
 * @param repositoryPath - the repository.
 * @param gitArguments - the subcommand and its arguments.
 * @returns stdout, trimmed.
 */
export function gitAsUser(repositoryPath: string, ...gitArguments: string[]): string {
  const child = spawnSync(gitExecutable, ['-C', repositoryPath, ...gitArguments], {
    encoding: 'utf8',
    env: scriptIdentity,
  });
  expect(child.status, `git ${gitArguments.join(' ')}: ${child.stderr}`).toBe(0);
  return child.stdout.trim();
}

/**
 * Writes files under a directory, making their folders.
 *
 * @param directory - the directory.
 * @param files - each file's POSIX path from the directory and its text.
 */
export function writeFiles(directory: string, files: ReadonlyArray<[string, string]>): void {
  for (const [path, text] of files) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
}

/**
 * Creates a repository with the files committed.
 *
 * @param directory - the repository's directory; created.
 * @param files - each file's POSIX path and text.
 * @returns the directory.
 */
export function createScriptedRepository(
  directory: string,
  files: ReadonlyArray<[string, string]>,
): string {
  mkdirSync(directory, { recursive: true });
  git(directory, 'init', '--quiet', '--initial-branch=main');
  // A local setting, so a machine-wide `core.autocrlf=true` cannot reach the printed undo's git.
  git(directory, 'config', 'core.autocrlf', 'false');
  writeFiles(directory, files);
  git(directory, 'add', '--all');
  git(directory, 'commit', '--quiet', '-m', 'Stainless config');
  return directory;
}

/**
 * Lists every directory and file under a directory with each file's bytes, leaving out `.git`.
 *
 * @param directory - the directory.
 * @returns one line per entry, sorted: `dir <path>` or `file <path> <base64 bytes>`.
 */
export function snapshotTree(directory: string): readonly string[] {
  return (
    readdirSync(directory, { recursive: true, withFileTypes: true })
      .map((entry) => ({
        entry,
        path: relative(directory, join(entry.parentPath, entry.name)).replaceAll('\\', '/'),
      }))
      // Left out before it is read: git's own maintenance creates and deletes files there meanwhile.
      .filter(({ path }) => !/^\.git(?:\/|$)/.test(path))
      .map(({ entry, path }) =>
        entry.isDirectory()
          ? `dir ${path}`
          : `file ${path} ${readFileSync(join(entry.parentPath, entry.name)).toString('base64')}`,
      )
      .sort()
  );
}

/**
 * Runs a printed undo, each command in a POSIX shell in the undo's directory, as a user would.
 *
 * @param undo - the undo.
 */
export function runUndo(undo: IImportUndo): void {
  for (const command of undo.commands) {
    const child = spawnSync('sh', ['-c', command], { cwd: undo.directory, encoding: 'utf8' });
    expect(child.status, `${command}: ${child.stderr}`).toBe(0);
  }
}

/**
 * Runs a printed PowerShell undo, each command in Windows PowerShell in the undo's directory, as a
 * user would paste it.
 *
 * @param undo - the undo.
 */
export function runPowershellUndo(undo: IImportUndo): void {
  for (const command of undo.commands) {
    const child = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `$ErrorActionPreference = 'Stop'; Set-Location -LiteralPath '${undo.directory.replaceAll("'", "''")}'; ${command}; exit $LASTEXITCODE`,
      ],
      { encoding: 'utf8' },
    );
    expect(child.status, `${command}: ${child.stderr}`).toBe(0);
  }
}
