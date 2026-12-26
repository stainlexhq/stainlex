import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { EnvService } from '@stainlex/core';
import { mcpServerDependencies } from '@stainlex/target-typescript';

import { sdkDevDependencies } from '../packages/targets/typescript/src/constants/sdk-dev-dependencies.constant.ts';
import type { IPackageManifest } from './interfaces/package-manifest.interface.ts';
import type { IPnpmLockedDependency, IPnpmLockfile } from './interfaces/seed-plan.interface.ts';
import { resolveFrozenCacheEnvironment } from './lib/seed-release-age.mjs';
import { mcpYarnLockfile } from './seed-mcp-package.mjs';
import { planSeed, seedCacheKeyInputs } from './seed-sdk-store.mjs';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));

describe('planSeed', () => {
  const scratchRoot = join(repositoryRoot, '..', 'scratch-seed');
  const plan = planSeed(repositoryRoot, scratchRoot);

  it('builds the readme fixture with the built CLI, then installs a copy of its output', () => {
    expect(plan.fixtureDirectory).toBe(join(repositoryRoot, 'test/fixtures/readme'));
    expect(plan.buildCommand.args).toEqual([
      join(repositoryRoot, 'apps/cli/dist/main.js'),
      'build',
      '--skip-tests',
    ]);
    expect(plan.buildCommand.cwd).toBe(join(scratchRoot, 'fixture'));
    expect(plan.generatedOutputPath).toBe(join(scratchRoot, 'fixture', 'out/typescript'));
  });

  it('installs with the SDK own bootstrap, in a directory outside the repository', () => {
    expect(plan.installCommand).toEqual({
      command: 'bash',
      args: ['scripts/bootstrap'],
      cwd: plan.sdkPath,
    });
    expect(plan.sdkPath).toBe(join(scratchRoot, 'acme-typescript'));
  });

  it('installs the MCP server dependencies from a package.json rendered from the constant', () => {
    const manifest = JSON.parse(plan.mcpServerPackageJson) as IPackageManifest;
    expect(manifest.dependencies).toEqual({
      ...mcpServerDependencies.server,
      '@modelcontextprotocol/sdk': '1.32.3',
    });
    expect(manifest.devDependencies).toEqual(mcpServerDependencies.serverDevelopment);
    const ranges = [manifest.dependencies, manifest.devDependencies].flatMap((group) =>
      Object.values(group ?? {}),
    );
    expect(ranges.filter((range) => /^[\^~]/u.test(range))).toEqual([]);
    expect(plan.mcpServerInstallCommand.args).toContain('--frozen-lockfile');
    expect(plan.mcpServerPackageJson.endsWith('}\n')).toBe(true);
    expect(plan.mcpServerInstallCommand.cwd).toBe(plan.mcpServerPath);
    expect(plan.mcpServerPath).toBe(join(scratchRoot, 'acme-mcp-server'));
  });

  it("installs the packages of the server's Worker, and runs none of their install scripts", () => {
    expect(JSON.parse(plan.mcpWorkerPackageJson)).toMatchObject({
      dependencies: mcpServerDependencies.worker,
      devDependencies: mcpServerDependencies.workerDevelopment,
    });
    expect(plan.mcpWorkerInstallCommand).toMatchObject({
      args: expect.arrayContaining(['--frozen-lockfile', '--ignore-scripts']) as string[],
      cwd: join(scratchRoot, 'acme-mcp-worker'),
    });
  });
});

describe('mcpServerDependencies', () => {
  it('changes the seed cache key when mcpServerDependencies changes', () => {
    const constantPath =
      'packages/targets/typescript/src/constants/mcp-server-dependencies.constant.ts';
    expect(seedCacheKeyInputs).toContain(constantPath);
    const workflow = readFileSync(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
    expect(workflow).toContain(`'${constantPath}'`);
  });

  it.each(['mcpServer', 'mcpWorker'] as const)(
    'commits a seed lockfile whose specifiers are the rendered manifest: %s',
    (name) => {
      const plan = planSeed(repositoryRoot, join(repositoryRoot, '..', 'scratch-seed'));
      const manifest = JSON.parse(plan[`${name}PackageJson`]) as IPackageManifest;
      const lockfile = parse(readFileSync(plan[`${name}Lockfile`], 'utf8')) as IPnpmLockfile;
      const { dependencies, devDependencies } = lockfile.importers['.'] ?? { dependencies: {} };
      const specifiersOf = (group: Readonly<Record<string, IPnpmLockedDependency>> = {}): object =>
        Object.fromEntries(Object.entries(group).map(([name, { specifier }]) => [name, specifier]));

      expect(specifiersOf(dependencies)).toEqual(manifest.dependencies);
      expect(specifiersOf(devDependencies)).toEqual(manifest.devDependencies);
    },
  );

  it('pins the v1 MCP SDK as a caret range and drops the Deno worker library', () => {
    expect(mcpServerDependencies.server['@modelcontextprotocol/sdk']).toBe('^1.32.3');
    expect(mcpServerDependencies.server['fuse.js']).toBe('7.1.0');
    expect(mcpServerDependencies.server.minisearch).toBe('7.2.0');
    expect(Object.keys(mcpServerDependencies.server)).not.toContain('@valtown/deno-http-worker');
  });
});

describe('the committed Yarn lockfile (R86)', () => {
  it('locks every dependency of the SDK and its MCP server, so that a frozen install resolves none', () => {
    const lockfile = readFileSync(join(repositoryRoot, mcpYarnLockfile), 'utf8');
    const patterns = new Set(
      [...lockfile.matchAll(/^(\S.*):$/gmu)].flatMap(([, line = '']) =>
        line.split(', ').map((pattern) => pattern.replaceAll('"', '')),
      ),
    );
    const { server, serverDevelopment, serverOptional } = mcpServerDependencies;
    // The server of an SDK with no more than the code tool and the docs search needs only these.
    const serverNames = ['@modelcontextprotocol/sdk', 'minisearch', 'pino', 'typescript', 'yargs'];
    const expected = [
      ...Object.entries({ ...sdkDevDependencies }),
      ...Object.entries(server).filter(([name]) => serverNames.includes(name)),
      ...Object.entries({ ...serverDevelopment, ...serverOptional }),
      // The server's link to the SDK, as `packages/mcp-server/package.json` names it.
      ['@acme/sdk', 'link:../..'],
    ].map(([name, range]) => `${name}@${range}`);

    expect(expected.filter((pattern) => !patterns.has(pattern))).toEqual([]);
  });
});

describe('seedCacheKeyInputs', () => {
  it('holds the seeds themselves, so that a cache an older seed filled is not used again (R86)', () => {
    expect(seedCacheKeyInputs).toEqual(
      expect.arrayContaining([
        'tools/seed-sdk-store.mjs',
        'tools/seed-mcp-package.mjs',
        'tools/seeds/mcp-server-yarn.lock',
        'tools/seed-docs-site-cache.mjs',
        'tools/lib/seed-release-age.mjs',
      ]),
    );
  });

  it('is checked in CI after the last seed (R86)', () => {
    const workflow = readFileSync(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
    expect(workflow).toMatch(
      /node tools\/seed-sdk-store\.mjs\n +node tools\/seed-mcp-package\.mjs\n +node tools\/seed-docs-site-cache\.mjs\n +node tools\/check-seeded-metadata\.mjs "\$pnpm_config_cache_dir"\n/u,
    );
  });

  it('is exactly what the CI cache key hashes, and each input exists', () => {
    const workflow = readFileSync(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
    const hashed = seedCacheKeyInputs.map((path) => `'${path}'`).join(', ');
    expect(workflow).toContain(`hashFiles(${hashed})`);
    for (const path of seedCacheKeyInputs) {
      expect(() => readFileSync(join(repositoryRoot, path))).not.toThrow();
    }
  });
});

describe('the seeded MCP server install', () => {
  const environment = new EnvService().resolveProcessEnvironment();
  // The copy of the environment is case-sensitive, and Windows reports its variable names in any case.
  const storeDirectory = Object.entries(environment).find(
    ([name]) => name.toLowerCase() === 'pnpm_config_store_dir',
  )?.[1];

  it.skipIf(storeDirectory === undefined)(
    'installs the rendered manifest offline from the seeded store, frozen to the committed lockfile',
    async () => {
      const plan = planSeed(repositoryRoot, mkdtempSync(join(tmpdir(), 'stainlex-mcp-install-')));
      try {
        mkdirSync(plan.mcpServerPath, { recursive: true });
        writeFileSync(join(plan.mcpServerPath, 'package.json'), plan.mcpServerPackageJson);
        cpSync(plan.mcpServerLockfile, join(plan.mcpServerPath, 'pnpm-lock.yaml'));
        await promisify(execFile)(
          'pnpm',
          ['install', '--ignore-workspace', '--frozen-lockfile', '--offline'],
          {
            cwd: plan.mcpServerPath,
            env: { ...environment, ...resolveFrozenCacheEnvironment(environment) },
            shell: process.platform === 'win32',
          },
        );
        expect(existsSync(join(plan.mcpServerPath, 'node_modules/@modelcontextprotocol/sdk'))).toBe(
          true,
        );
      } finally {
        rmSync(join(plan.mcpServerPath, '..'), { recursive: true, force: true });
      }
    },
    240_000,
  );
});
