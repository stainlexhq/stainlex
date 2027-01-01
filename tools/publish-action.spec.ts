import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EnvService } from '@stainlex/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const scriptPath = fileURLToPath(new URL('release/publish-action.sh', import.meta.url));

/** The identity and the empty git configuration of every command here, the script's included. */
const gitEnvironment: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'spec',
  GIT_AUTHOR_EMAIL: 'spec@example.invalid',
  GIT_COMMITTER_NAME: 'spec',
  GIT_COMMITTER_EMAIL: 'spec@example.invalid',
  GIT_CONFIG_NOSYSTEM: '1',
};

/**
 * `tools/release/publish-action.sh` against a local bare repository that stands in for GitHub's: what the
 * `action` job of `release.yml` runs. The checkout is shallow, as `actions/checkout` makes it.
 */
describe('publish-action.sh', () => {
  let root: string;
  let remote: string;
  let checkout: string;

  function git(cwd: string, ...args: string[]): string {
    const child = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {
      cwd,
      encoding: 'utf8',
      env: new EnvService().resolveChildEnvironment(gitEnvironment),
    });
    expect(child.status, `git ${args.join(' ')}: ${child.stderr}`).toBe(0);
    return child.stdout.trim();
  }

  /** Writes a `dist/` as the build leaves it, with a file in a hidden folder and one git would ignore. */
  function writeDist(version: string, content: string): string {
    const dist = mkdtempSync(join(root, 'dist-'));
    const files = {
      'main.mjs': content,
      'preview/action.yml': 'name: preview\n',
      'tree/.stainless/workspace.json': '{}\n',
      'workflows/stainlex-preview.yml': `uses: stainlexhq/stainlex/preview@action-v${version}\n`,
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dist, path)), { recursive: true });
      writeFileSync(join(dist, path), text);
    }
    return dist;
  }

  /** Runs the script in the checkout. */
  function publish(version: string, dist: string, ...flags: string[]): [number | null, string] {
    const child = spawnSync(
      'bash',
      [scriptPath.replaceAll(sep, '/'), dist.replaceAll(sep, '/'), version, ...flags],
      {
        cwd: checkout,
        encoding: 'utf8',
        env: new EnvService().resolveChildEnvironment(gitEnvironment),
      },
    );
    return [child.status, `${child.stdout}${child.stderr}`];
  }

  /** Every branch and tag of the remote with its commit. */
  const listRefs = (): string[] =>
    git(remote, 'for-each-ref', '--format=%(refname) %(objectname)').split('\n');

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-publish-action-'));
    remote = join(root, 'remote.git');
    const seed = join(root, 'seed');
    git(root, 'init', '--quiet', '--bare', '--initial-branch=main', remote);
    git(root, 'clone', '--quiet', remote, seed);
    writeFileSync(join(seed, '.gitignore'), 'main.mjs\n');
    git(seed, 'add', '--all');
    git(seed, 'commit', '--quiet', '-m', 'first');
    git(seed, 'commit', '--quiet', '--allow-empty', '-m', 'release');
    git(seed, 'push', '--quiet', 'origin', 'HEAD:main');
    checkout = join(root, 'checkout');
    const url = `file:///${remote.replaceAll(sep, '/').replace(/^\//u, '')}`;
    git(root, 'clone', '--quiet', '--depth', '1', url, checkout);
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('makes dist/ the root of action-dist, whole, and tags it with the version and the major version', () => {
    const [status, output] = publish('0.7.0', writeDist('0.7.0', 'one'));

    expect(status, output).toBe(0);
    const commit = git(remote, 'rev-parse', 'refs/heads/action-dist');
    expect(git(remote, 'rev-parse', 'action-v0.7.0', 'action-v0').split('\n')).toEqual([
      commit,
      commit,
    ]);
    expect(git(remote, 'ls-tree', '-r', '--name-only', 'action-v0.7.0').split('\n')).toEqual([
      'main.mjs',
      'preview/action.yml',
      'tree/.stainless/workspace.json',
      'workflows/stainlex-preview.yml',
    ]);
    expect(git(checkout, 'status', '--porcelain')).toBe('');
  });

  it('puts the next version on top, moves action-v0 to it and leaves the version before where it was', () => {
    publish('0.7.0', writeDist('0.7.0', 'one'));
    const first = git(remote, 'rev-parse', 'action-v0.7.0');

    const [status, output] = publish('0.8.0', writeDist('0.8.0', 'two'));

    expect(status, output).toBe(0);
    const second = git(remote, 'rev-parse', 'action-v0.8.0');
    expect(git(remote, 'rev-parse', 'action-v0.8.0^')).toBe(first);
    expect(git(remote, 'rev-parse', 'action-v0', 'action-dist').split('\n')).toEqual([
      second,
      second,
    ]);
    expect(git(remote, 'rev-parse', 'action-v0.7.0')).toBe(first);
  });

  it('ends well when the version is published already with the same files, and refuses other files', () => {
    publish('0.7.0', writeDist('0.7.0', 'one'));
    const before = listRefs();

    const [same] = publish('0.7.0', writeDist('0.7.0', 'one'));
    const [other, output] = publish('0.7.0', writeDist('0.7.0', 'changed'));

    expect(same).toBe(0);
    expect(other).toBe(1);
    expect(output).toContain('A published version never changes');
    expect(listRefs()).toEqual(before);
  });

  it('pushes nothing in a dry run', () => {
    const before = listRefs();

    const [status, output] = publish('0.7.0', writeDist('0.7.0', 'one'), '--dry-run');

    expect(status, output).toBe(0);
    expect(listRefs()).toEqual(before);
  });

  it('refuses a dist/ whose workflows name another version, and a version that is none', () => {
    const before = listRefs();

    expect(publish('0.8.0', writeDist('0.7.0', 'one'))[0]).toBe(1);
    expect(publish('v0.7.0', writeDist('0.7.0', 'one'))[0]).toBe(1);
    expect(listRefs()).toEqual(before);
  });

  it('pushes none of the refs when the repository refuses one of them', () => {
    const before = listRefs();
    writeFileSync(join(remote, 'hooks', 'update'), '#!/bin/sh\n[ "$1" != refs/tags/action-v0 ]\n', {
      mode: 0o755,
    });

    expect(publish('0.7.0', writeDist('0.7.0', 'one'))[0]).not.toBe(0);
    expect(listRefs()).toEqual(before);
  });
});
