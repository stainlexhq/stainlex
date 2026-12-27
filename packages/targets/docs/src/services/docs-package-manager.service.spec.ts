import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import type { IDocsPackageManager } from '../interfaces/i-docs-package-manager.js';
import { DocsInstallRootService } from './docs-install-root.service.js';
import { DocsPackageManagerService } from './docs-package-manager.service.js';

const repositoryPath = join('C:/my work', 'api');

/** The package manager of a site inside a workspace, whose lockfile is in the workspace's root. */
describe('DocsPackageManagerService, in a workspace', () => {
  const service = new DocsPackageManagerService(new DocsInstallRootService());
  /** The files, by their path from the repository. */
  let files: Record<string, string> = {};

  beforeEach(() => {
    files = { 'docs/package.json': '{}' };
  });

  function resolve(sitePath = 'docs'): Promise<IDocsPackageManager | null> {
    const byPath = new Map(
      Object.entries(files).map(([path, text]) => [join(repositoryPath, path), text]),
    );
    return service.resolve({
      projectPath: join(repositoryPath, sitePath),
      isOffline: false,
      fileSystem: {
        exists: (path) => Promise.resolve(byPath.has(path)),
        readFile: (path) => {
          const text = byPath.get(path);
          return text === undefined ? Promise.reject(new Error('ENOENT')) : Promise.resolve(text);
        },
      },
    });
  }

  it.each([
    ['yarn.lock', '# yarn lockfile v1', 'yarn', ['install', '--frozen-lockfile']],
    ['yarn.lock', '__metadata:\n', 'yarn', ['install', '--immutable']],
    [
      'package-lock.json',
      '{}',
      'npm',
      ['ci', '--no-audit', '--no-fund', `--prefix=${repositoryPath}`],
    ],
    ['pnpm-lock.yaml', '', 'pnpm', ['install', '--frozen-lockfile']],
  ])('keeps to the lockfile of the root: %s %j', async (lockfile, text, name, installArgs) => {
    files['package.json'] = '{ "workspaces": ["docs"] }';
    files[lockfile] = text;

    expect(await resolve()).toMatchObject({
      name,
      installArgs,
      isLockfileFrozen: true,
      installRoot: repositoryPath,
    });
  });

  it.each([
    ['["docs"]', true],
    ['["./docs/"]', true],
    ['["*"]', true],
    ['["Docs"]', true],
    ['{ "packages": ["docs"], "nohoist": [] }', true],
    ['["*", "!docs"]', false],
    ['["packages/*"]', false],
    ['[]', false],
    ['3', false],
  ])('reads whether the site is in the workspace from %s', async (workspaces, isMember) => {
    files['package.json'] = `\uFEFF{ "workspaces": ${workspaces} }`;
    files['yarn.lock'] = '# yarn lockfile v1';

    // A site that is not in it is on its own: its install writes only its own lockfile.
    expect(await resolve()).toMatchObject(
      isMember
        ? { name: 'yarn', isLockfileFrozen: true }
        : {
            name: 'npm',
            isLockfileFrozen: false,
            installRoot: join(repositoryPath, 'docs'),
          },
    );
  });

  it('finds the root over a folder with a package.json that is no workspace', async () => {
    files['sites/package.json'] = '{}';
    files['sites/docs/package.json'] = '{}';
    files['package.json'] = '{ "workspaces": ["sites/*"] }';
    files['package-lock.json'] = '{}';

    expect(await resolve('sites/docs')).toMatchObject({
      name: 'npm',
      isLockfileFrozen: true,
      installRoot: repositoryPath,
    });
  });

  it("takes the site's own lockfile first", async () => {
    files['package.json'] = '{ "workspaces": ["docs"] }';
    files['yarn.lock'] = '# yarn lockfile v1';
    files['docs/pnpm-lock.yaml'] = '';

    expect(await resolve()).toMatchObject({
      name: 'pnpm',
      installRoot: join(repositoryPath, 'docs'),
    });
  });

  it.each([
    ['package.json', '{ "workspaces": ["docs"], "packageManager": "yarn@1.22.22" }', 'yarn'],
    ['package.json', '{ "workspaces": ["docs"] }', 'npm'],
    ['pnpm-workspace.yaml', 'packages: [docs]', 'pnpm'],
  ])('installs a workspace with no lockfile yet plainly: %s %j', async (path, text, name) => {
    files[path] = text;

    expect(await resolve()).toMatchObject({ name, isLockfileFrozen: false });
  });

  it('runs no Bun workspace', async () => {
    files['package.json'] = '{ "workspaces": ["docs"] }';
    files['bun.lock'] = '';

    expect(await resolve()).toBeNull();
  });
});
