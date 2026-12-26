import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { KeepFilePathInvalidException } from '../exceptions/keep-file-path-invalid.exception.js';
import type { IGeneratedCommitRequest } from '../interfaces/i-generated-commit-request.js';
import type { IScaffoldCommit } from '../interfaces/i-scaffold-commit.js';
import { GeneratedCommitService } from './generated-commit.service.js';
import {
  commitFiles,
  createRepository,
  git,
  gitExecutable,
  RecordingProcessRunner,
} from './git-fixture.spec-support.js';
import { GeneratedBranchService } from './generated-branch.service.js';
import { GitRepositoryService } from './git-repository.service.js';

const specHash = '0123456789abcdef0123456789abcdef';
const configHash = 'fedcba9876543210fedcba9876543210';

let scratchDirectory: string;
let repositoryPath: string;
let service: GeneratedCommitService;
let collector: DiagnosticCollector;

/**
 * Writes a generator output directory.
 *
 * @param name - the directory's name under the scratch directory.
 * @param files - each file's path and content.
 * @returns the directory.
 */
function writeTree(name: string, files: ReadonlyArray<[string, string]>): string {
  const directory = join(scratchDirectory, name);
  for (const [path, content] of files) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
  return directory;
}

/**
 * Builds a request for the `generated` branch.
 *
 * @param treeDirectory - the generator's output.
 * @param overrides - fields that differ from the defaults.
 * @returns the request.
 */
function requestFor(
  treeDirectory: string,
  overrides: Partial<IGeneratedCommitRequest> = {},
): IGeneratedCommitRequest {
  return {
    repositoryPath,
    branch: 'generated',
    treeDirectory,
    target: 'typescript',
    keepFiles: [],
    scaffold: null,
    specHash,
    configHash,
    generatorVersion: '1.2.3',
    ...overrides,
  };
}

/** The scaffold of a docs target, none of it on the user's branch. */
function docsScaffold(scaffoldPaths: readonly string[]): IScaffoldCommit {
  return { ownedPaths: ['src/stainlex/'], scaffoldPaths, userScaffoldPaths: [] };
}

/**
 * Reads a blob's raw bytes as a string.
 *
 * @param revisionPath - `<revision>:<path>`.
 * @returns its content, not trimmed.
 */
function readBlob(revisionPath: string): string {
  const child = spawnSync(gitExecutable, ['show', revisionPath], {
    cwd: repositoryPath,
    encoding: 'utf8',
  });
  return child.stdout;
}

/**
 * Parses a message's trailers with `git interpret-trailers --parse`.
 *
 * @param message - the commit message.
 * @returns the trailer lines, trimmed.
 */
function parseTrailers(message: string): string {
  const child = spawnSync(gitExecutable, ['interpret-trailers', '--parse'], {
    input: message,
    encoding: 'utf8',
  });
  return child.stdout.trim();
}

describe('GeneratedCommitService', () => {
  beforeEach(() => {
    scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-generated-commit-spec-'));
    repositoryPath = createRepository(scratchDirectory, 'repo', 'main', [['seed.txt', 's\n']]);
    git(repositoryPath, ['branch', 'generated']);
    const runner = new RecordingProcessRunner();
    service = new GeneratedCommitService(
      new GitRepositoryService(runner, gitExecutable),
      new GeneratedBranchService(runner, gitExecutable),
    );
    collector = new DiagnosticCollector(diagnosticCatalogue);
  });

  afterEach(() => {
    rmSync(scratchDirectory, { recursive: true, force: true });
  });

  it('writes trailers that git parses back, and commits nothing for identical inputs', async () => {
    const tree = writeTree('out', [['src/a.ts', 'a\n']]);

    const commit = await service.commit(requestFor(tree), collector);
    const again = await service.commit(requestFor(tree), collector);

    expect(commit).toBe(git(repositoryPath, ['rev-parse', 'generated']));
    expect(again).toBeNull();
    const message = git(repositoryPath, ['log', '-1', '--format=%B', 'generated']);
    expect(parseTrailers(message)).toBe(
      `Stainlex-Generator: 1.2.3\nStainlex-Spec-Hash: ${specHash}\nStainlex-Config-Hash: ${configHash}`,
    );
    expect(git(repositoryPath, ['rev-list', '--count', 'generated'])).toBe('2');
  });

  it("commits the caller's text in place of the fixed one, never taking a Stainlex trailer from it", async () => {
    const tree = writeTree('out', [['src/a.ts', 'a\n']]);
    const messageText = [
      'feat(api): an edited subject',
      '',
      'A person wrote this.',
      'Stainlex-Generated-Commit: 0000000000000000000000000000000000000000',
      'stainlex-spec-hash: forged',
      '',
      'Stainlex-Generator: 9.9.9',
      '',
    ].join('\n');

    await service.commit(requestFor(tree, { messageText }), collector);

    const message = git(repositoryPath, ['log', '-1', '--format=%B', 'generated']);
    expect(message).toBe(
      [
        'feat(api): an edited subject',
        '',
        'A person wrote this.',
        '',
        'Stainlex-Generator: 1.2.3',
        `Stainlex-Spec-Hash: ${specHash}`,
        `Stainlex-Config-Hash: ${configHash}`,
      ].join('\n'),
    );
  });

  it('commits hostile text as data, byte for byte, with no shell running any of it', async () => {
    const tree = writeTree('out', [['src/a.ts', 'a\n']]);
    const marker = 'stainlex-hostile-marker';
    const messageText = [
      `--amend $(touch ${marker}) \`touch ${marker}\``,
      '',
      `; touch ${marker} && echo "double" 'single' | tee ${marker}`,
      `& type nul > ${marker} %PATH% ^& echo`,
    ].join('\n');

    await service.commit(requestFor(tree, { messageText }), collector);

    expect(git(repositoryPath, ['log', '-1', '--format=%B', 'generated'])).toBe(
      [
        messageText,
        '',
        'Stainlex-Generator: 1.2.3',
        `Stainlex-Spec-Hash: ${specHash}`,
        `Stainlex-Config-Hash: ${configHash}`,
      ].join('\n'),
    );
    for (const directory of [repositoryPath, scratchDirectory, process.cwd(), tmpdir()]) {
      expect(existsSync(join(directory, marker))).toBe(false);
    }
  });

  it('commits again when the output and one of the three values change', async () => {
    const tree = writeTree('out', [['src/a.ts', 'a\n']]);
    await service.commit(requestFor(tree), collector);

    const changedTree = writeTree('out2', [['src/a.ts', 'b\n']]);

    const next = await service.commit(
      requestFor(changedTree, { generatorVersion: '1.2.4' }),
      collector,
    );

    expect(next).toBe(git(repositoryPath, ['rev-parse', 'generated']));
    expect(git(repositoryPath, ['log', '-1', '--format=%s', 'generated'])).toBe(
      'chore: update generated SDK',
    );
    expect(parseTrailers(git(repositoryPath, ['log', '-1', '--format=%B', 'generated']))).toContain(
      'Stainlex-Generator: 1.2.4',
    );
  });

  it('keeps a keep_files path the generator deleted, byte-identical, and raises the note', async () => {
    git(repositoryPath, ['checkout', '--quiet', '-b', 'scratch']);
    commitFiles(repositoryPath, [['custom/keep.bin', 'kept\r\nbytes\n']], 'add keep');
    git(repositoryPath, ['branch', '--force', 'generated', 'scratch']);
    git(repositoryPath, ['checkout', '--quiet', 'main']);
    const tree = writeTree('out', [['src/a.ts', 'a\n']]);

    await service.commit(requestFor(tree, { keepFiles: ['custom/keep.bin'] }), collector);

    const kept = readBlob('generated:custom/keep.bin');
    expect(kept).toBe('kept\r\nbytes\n');
    const notes = collector.list().filter((d) => d.code === 'Repo/KeepFileKept');
    expect(notes.map((d) => d.message)).toEqual([expect.stringContaining('custom/keep.bin')]);
    expect(git(repositoryPath, ['ls-tree', '-r', '--name-only', 'generated'])).toContain(
      'src/a.ts',
    );
  });

  it('never overwrites a keep_files path or examples/ with generator output', async () => {
    git(repositoryPath, ['checkout', '--quiet', '-b', 'scratch']);
    commitFiles(
      repositoryPath,
      [
        ['keep.txt', 'mine\n'],
        ['examples/foo.ts', 'example\n'],
      ],
      'add kept',
    );
    git(repositoryPath, ['branch', '--force', 'generated', 'scratch']);
    git(repositoryPath, ['checkout', '--quiet', 'main']);
    const tree = writeTree('out', [
      ['keep.txt', 'generator\n'],
      ['examples/foo.ts', 'generator\n'],
    ]);

    await service.commit(requestFor(tree, { keepFiles: ['keep.txt'] }), collector);

    expect(readBlob('generated:keep.txt')).toBe('mine\n');
    expect(readBlob('generated:examples/foo.ts')).toBe('example\n');
    expect(readFileSync(join(tree, 'keep.txt'), 'utf8')).toBe('generator\n');
    const messages = collector.list().map((d) => d.message);
    expect(messages).toHaveLength(2);
  });

  it('raises no note for a kept path the generator wrote identically, examples/ included', async () => {
    git(repositoryPath, ['checkout', '--quiet', '-b', 'scratch']);
    commitFiles(
      repositoryPath,
      [
        ['keep.txt', 'same\n'],
        ['examples/foo.ts', 'same\n'],
        ['dir/x.txt', 'x\n'],
      ],
      'add kept',
    );
    git(repositoryPath, ['branch', '--force', 'generated', 'scratch']);
    git(repositoryPath, ['checkout', '--quiet', 'main']);
    const tree = writeTree('out', [
      ['keep.txt', 'same\n'],
      ['examples/foo.ts', 'same\n'],
      ['dir/x.txt', 'x\n'],
      ['src/a.ts', 'a\n'],
    ]);

    await service.commit(requestFor(tree, { keepFiles: ['keep.txt', 'dir'] }), collector);

    expect(collector.list()).toHaveLength(0);
  });

  it('raises a note for a kept directory the generator changed', async () => {
    git(repositoryPath, ['checkout', '--quiet', '-b', 'scratch']);
    commitFiles(repositoryPath, [['dir/x.txt', 'x\n']], 'add kept');
    git(repositoryPath, ['branch', '--force', 'generated', 'scratch']);
    git(repositoryPath, ['checkout', '--quiet', 'main']);
    const tree = writeTree('out', [['dir/x.txt', 'changed\n']]);

    await service.commit(requestFor(tree, { keepFiles: ['dir'] }), collector);

    expect(collector.list().map((d) => d.code)).toEqual(['Repo/KeepFileKept']);
    expect(readBlob('generated:dir/x.txt')).toBe('x\n');
  });

  it('commits a scaffold file the first time', async () => {
    const tree = writeTree('out', [
      ['astro.config.mjs', 'generated config\n'],
      ['src/stainlex/sdk.json', '{}\n'],
    ]);

    await service.commit(
      requestFor(tree, { target: 'docs', scaffold: docsScaffold(['astro.config.mjs']) }),
      collector,
    );

    expect(readBlob('generated:astro.config.mjs')).toBe('generated config\n');
    expect(collector.list()).toEqual([]);
  });

  it('keeps an edited scaffold file on the next generated commit', async () => {
    const scaffold = {
      target: 'docs',
      scaffold: docsScaffold(['astro.config.mjs', 'package.json']),
    };
    git(repositoryPath, ['checkout', '--quiet', '-b', 'scratch']);
    commitFiles(
      repositoryPath,
      [
        ['astro.config.mjs', 'my config\n'],
        ['package.json', '{"scaffold":true}\n'],
        ['src/stainlex/sdk.json', '{}\n'],
      ],
      'the user edits the scaffold',
    );
    git(repositoryPath, ['branch', '--force', 'generated', 'scratch']);
    git(repositoryPath, ['checkout', '--quiet', 'main']);
    const tree = writeTree('out', [
      ['astro.config.mjs', 'generated config\n'],
      ['package.json', '{"scaffold":true}\n'],
      ['src/stainlex/sdk.json', '{"changed":true}\n'],
    ]);

    await service.commit(requestFor(tree, scaffold), collector);

    expect(readBlob('generated:astro.config.mjs')).toBe('my config\n');
    expect(readBlob('generated:package.json')).toBe('{"scaffold":true}\n');
    expect(readBlob('generated:src/stainlex/sdk.json')).toBe('{"changed":true}\n');
    expect(collector.list().map(({ code, message }) => ({ code, message }))).toEqual([
      {
        code: 'Repo/KeepFileKept',
        message: expect.stringContaining("'astro.config.mjs'") as string,
      },
    ]);
  });

  /**
   * Adds a bare `origin` that holds a `generated` branch with one commit of its own, and removes
   * the local `generated` branch, so only `origin/generated` is left.
   *
   * @returns the commit `origin/generated` points at.
   */
  function leaveOnlyOriginGenerated(): string {
    const originPath = join(scratchDirectory, 'origin.git');
    mkdirSync(originPath);
    git(originPath, ['init', '--quiet', '--bare', '--initial-branch=main']);
    git(repositoryPath, ['remote', 'add', 'origin', originPath]);
    git(repositoryPath, ['switch', '--quiet', '--create', 'work', 'generated']);
    commitFiles(repositoryPath, [['from-origin.txt', 'o\n']], 'remote generated');
    git(repositoryPath, ['push', '--quiet', 'origin', 'work:generated']);
    git(repositoryPath, ['switch', '--quiet', 'main']);
    git(repositoryPath, ['branch', '--delete', '--force', 'generated', 'work']);
    return git(repositoryPath, ['rev-parse', 'refs/remotes/origin/generated']);
  }

  it('creates a missing local generated branch from origin/generated and commits on top of it (ON-39)', async () => {
    const originTip = leaveOnlyOriginGenerated();
    const tree = writeTree('out', [['src/a.ts', 'a\n']]);

    const commit = await service.commit(requestFor(tree), collector);

    expect(commit).toBe(git(repositoryPath, ['rev-parse', 'generated']));
    expect(git(repositoryPath, ['rev-parse', 'generated~1'])).toBe(originTip);
    expect(git(repositoryPath, ['rev-parse', 'refs/remotes/origin/generated'])).toBe(originTip);
  });

  it('starts generated with a parentless root commit when neither branch exists (ON-39)', async () => {
    git(repositoryPath, ['branch', '--delete', '--force', 'generated']);
    const mainTip = git(repositoryPath, ['rev-parse', 'main']);
    const tree = writeTree('out', [['src/a.ts', 'a\n']]);

    const commit = await service.commit(requestFor(tree), collector);
    const again = await service.commit(requestFor(tree), collector);

    expect(commit).toBe(git(repositoryPath, ['rev-parse', 'generated']));
    expect(git(repositoryPath, ['rev-list', '--parents', '-n1', 'generated'])).toBe(commit);
    expect(git(repositoryPath, ['rev-list', '--count', 'generated'])).toBe('1');
    expect(git(repositoryPath, ['ls-tree', '-r', '--name-only', 'generated'])).toBe('src/a.ts');
    expect(parseTrailers(git(repositoryPath, ['log', '-1', '--format=%B', 'generated']))).toContain(
      `Stainlex-Spec-Hash: ${specHash}`,
    );
    expect(again).toBeNull();
    expect(git(repositoryPath, ['rev-parse', 'main'])).toBe(mainTip);
  });

  it('never resets a local generated branch that is ahead of origin/generated', async () => {
    const originTip = leaveOnlyOriginGenerated();
    git(repositoryPath, ['branch', 'generated', originTip]);
    git(repositoryPath, ['switch', '--quiet', 'generated']);
    const localTip = commitFiles(repositoryPath, [['local.txt', 'l\n']], 'local generated');
    git(repositoryPath, ['switch', '--quiet', 'main']);
    const tree = writeTree('out', [['src/a.ts', 'a\n']]);

    await service.commit(requestFor(tree), collector);

    expect(git(repositoryPath, ['rev-parse', 'generated~1'])).toBe(localTip);
    expect(git(repositoryPath, ['rev-parse', 'refs/remotes/origin/generated'])).toBe(originTip);
  });

  it.each([
    '../outside',
    '/abs',
    '\\\\server\\share\\x',
    'C:\\x',
    'C:x',
    'a\\..\\..\\x',
    '.git/config',
    '.GIT/config',
    '.Git',
    '.',
  ])('rejects the keep_files path %s, committing nothing', async (keepFile) => {
    const tree = writeTree('out', [['src/a.ts', 'a\n']]);
    const tipBefore = git(repositoryPath, ['rev-parse', 'generated']);

    const failure = await service
      .commit(requestFor(tree, { keepFiles: [keepFile] }), collector)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(KeepFilePathInvalidException);
    expect(git(repositoryPath, ['rev-parse', 'generated'])).toBe(tipBefore);
  });
});
