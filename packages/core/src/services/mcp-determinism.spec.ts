import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { buildTreeManifest } from '../../../../test/support/tree-manifest.mjs';
import { createStainlexCore } from '../core.module.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';
import { TargetCheckService } from './target-check.service.js';

/** The repository root, where the fixture and the guard live. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** A name the guard bans, spelled so that the guard does not find it in this file. */
const hostedName = ['api', 'stainless', 'com'].join('.');

/** The one guard, with the one list of banned names (P8, D179). */
const hostedNameChecker = join(repositoryRoot, 'tools/check-no-hosted-stainless.mjs');

/** Every shape of MCP server the config can ask for, as the `typescript` target's keys after `package_name`. */
const mcpFixtures: ReadonlyArray<readonly [string, string]> = [
  ['the default server', 'options: { mcp_server: true }'],
  [
    'a docs-only server, installed by Yarn',
    'options: { package_manager: yarn, mcp_server: { enable_code_tool: false } }',
  ],
  [
    'a code-only server, installed by npm',
    'options: { package_manager: npm, mcp_server: { enable_docs_tool: false } }',
  ],
  [
    'a server that is published',
    'publish: { npm: { auth_method: oidc } }, options: { mcp_server: { package_name: "@acme/mcp", instructions: Amounts are in pence., code_exec_permissions: { allow_http_gets: true, blocked_methods: [create] }, publish: { docker: { image_name: acme/mcp, release_environment: release } } } }',
  ],
];

/**
 * The whole output of an SDK with an MCP server, its release files included, through the real composition root (F31,
 * M9 task 761). Only the toolchain checks are faked, since nothing here compiles.
 */
describe('the output of an SDK with an MCP server', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-mcp-determinism-'));
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  let counter = 0;

  beforeAll(() => {
    vi.spyOn(TargetCheckService.prototype, 'check').mockResolvedValue({
      outcome: TargetCheckOutcome.passed,
      uncheckedReason: null,
    });
  });

  afterAll(() => {
    vi.restoreAllMocks();
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Builds the acme fixture in a folder of its own.
   *
   * @param targetKeys - the `typescript` target's keys after `package_name`.
   * @returns the SDK's folder.
   */
  async function build(targetKeys: string): Promise<string> {
    counter += 1;
    const directory = join(temporaryRoot, String(counter));
    cpSync(join(repositoryRoot, 'test/fixtures/acme/m0'), directory, { recursive: true });
    const configPath = join(directory, 'stainlex.yml');
    const config = readFileSync(configPath, 'utf8');
    writeFileSync(
      configPath,
      config.replace('{ package_name: acme }', `{ package_name: acme, ${targetKeys} }`),
    );
    const outcome = await core.build(createAcmeBuildRequest(directory));
    expect(outcome.writtenTargets).toMatchObject([{ target: 'typescript' }]);
    return join(directory, 'out/typescript');
  }

  describe.each(mcpFixtures)('%s', (_name, targetKeys) => {
    let first: string;

    beforeAll(async () => {
      first = await build(targetKeys);
    });

    it('writes the same MCP bytes twice', async () => {
      const { files } = buildTreeManifest(first);

      expect(Object.keys(files)).toContain('packages/mcp-server/package.json');
      expect(buildTreeManifest(await build(targetKeys)).files).toEqual(files);
    });

    it('names no hosted Stainless service', () => {
      const guard = spawnSync(
        process.execPath,
        [hostedNameChecker, '--root', first, '--sdk-output'],
        { encoding: 'utf8' },
      );

      expect(guard.stdout).toBe('No hosted-Stainless identifiers in product source.\n');
      expect(guard.status).toBe(0);
    });

    it('fails on a hosted name in a file of the server', () => {
      const path = join(first, 'packages/mcp-server/planted.txt');
      writeFileSync(path, `https://${hostedName.toUpperCase()}/x`);
      const guard = spawnSync(
        process.execPath,
        [hostedNameChecker, '--root', first, '--sdk-output'],
        { encoding: 'utf8' },
      );
      rmSync(path);

      expect(guard.status).toBe(1);
      expect(guard.stdout).toContain(`packages/mcp-server/planted.txt: contains '${hostedName}'`);
    });
  });
});
