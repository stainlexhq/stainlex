import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { mcpServerDependencies } from '@stainlex/target-typescript';

import type { IPackageManifest } from './interfaces/seed-plan.interface.ts';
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
    expect(manifest.dependencies).toEqual(mcpServerDependencies.server);
    expect(plan.mcpServerPackageJson.endsWith('}\n')).toBe(true);
    expect(plan.mcpServerInstallCommand.cwd).toBe(plan.mcpServerPath);
    expect(plan.mcpServerPath).toBe(join(scratchRoot, 'acme-mcp-server'));
  });
});

describe('mcpServerDependencies', () => {
  it('changes the seed cache key when mcpServerDependencies changes', () => {
    const constantPath = 'packages/targets/typescript/src/constants/mcp-server-dependencies.constant.ts';
    expect(seedCacheKeyInputs).toContain(constantPath);
    const workflow = readFileSync(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
    expect(workflow).toContain(`'${constantPath}'`);
  });

  it('pins the v1 MCP SDK as a caret range and drops the Deno worker library', () => {
    expect(mcpServerDependencies.server['@modelcontextprotocol/sdk']).toBe('^1.32.3');
    expect(mcpServerDependencies.server['fuse.js']).toBe('7.1.0');
    expect(mcpServerDependencies.server.minisearch).toBe('7.2.0');
    expect(Object.keys(mcpServerDependencies.server)).not.toContain('@valtown/deno-http-worker');
  });
});

describe('seedCacheKeyInputs', () => {
  it('is exactly what the CI cache key hashes, and each input exists', () => {
    const workflow = readFileSync(join(repositoryRoot, '.github/workflows/ci.yml'), 'utf8');
    const hashed = seedCacheKeyInputs.map((path) => `'${path}'`).join(', ');
    expect(workflow).toContain(`hashFiles(${hashed})`);
    for (const path of seedCacheKeyInputs) {
      expect(() => readFileSync(join(repositoryRoot, path))).not.toThrow();
    }
  });
});
