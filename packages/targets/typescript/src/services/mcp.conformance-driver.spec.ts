import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ModelNamingService } from '@stainlex/sdk-model';
import { type IMcpDriverManifest, ToolchainKind } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { createTypescriptModule } from '../typescript.module.js';
import { McpConformanceDriver } from './mcp.conformance-driver.js';
import { McpNamingService } from './mcp-naming.service.js';

const { mcpConformanceDriver, typeScriptConformanceDriver } = createTypescriptModule(
  new ModelNamingService(),
);
const acmeModel = await buildAcmeFixtureModel();

const seedLockfile = fileURLToPath(
  new URL('../../../../../tools/seeds/mcp-server-pnpm-lock.yaml', import.meta.url),
);

/** Reads the driver's files for the acme fixture, path to content. */
const readFiles = (driver: McpConformanceDriver = mcpConformanceDriver): Map<string, string> =>
  new Map(driver.files(acmeModel).map(({ path, content }) => [path, content]));

const resolveInstalledPath = (specifier: string): string => join('installed', specifier);

/** A driver outside a stainlex checkout: it finds no seed. */
const installedDriver = new McpConformanceDriver(
  { typeScriptConformanceDriver, mcpNamingService: new McpNamingService() },
  tmpdir(),
);

describe('McpConformanceDriver (F31, M9 task 762)', () => {
  it('is keyed mcp, builds typescript and runs each transport', () => {
    expect(mcpConformanceDriver.target).toBe('mcp');
    expect(mcpConformanceDriver.buildTarget).toBe('typescript');
    expect(mcpConformanceDriver.runVariants).toEqual(['stdio', 'http']);
    expect(mcpConformanceDriver.buildVariants).toEqual([{ name: 'mcp', targetOptions: {} }]);
  });

  it('switches the server on only for a fixture that does not set the key', () => {
    expect(mcpConformanceDriver.fixtureOverlayDefault()).toEqual({
      keyPath: ['options', 'mcp_server'],
      value: true,
      unlessSet: [['options', 'mcp_server']],
    });
  });

  it('writes the manifest from the names the server is written with', () => {
    const manifest = JSON.parse(
      readFiles().get('conformance/mcp-manifest.json') ?? '{}',
    ) as IMcpDriverManifest;

    expect(manifest).toMatchObject({
      serverEntryPath: 'sdk/packages/mcp-server/dist/index.js',
      baseUrlVariable: 'ACME_BASE_URL',
      codeToolName: 'execute',
    });
    expect(manifest.methods.length).toBeGreaterThan(0);
    expect(new Set(manifest.methods.map(({ callShape }) => callShape))).toEqual(
      new Set(['request']),
    );
  });

  it('gives the same bytes twice, sorted, LF only, with no spec and nothing in the SDK', () => {
    const files = mcpConformanceDriver.files(acmeModel);
    const paths = files.map(({ path }) => path);

    expect(mcpConformanceDriver.files(acmeModel)).toEqual(files);
    expect(paths).toEqual([...paths].sort());
    expect(paths).toEqual(
      expect.arrayContaining([
        'conformance/mcp/driver.ts',
        'conformance/mcp/start-probe.ts',
        'conformance/src/error-kind.ts',
        'package.json',
        'pnpm-lock.yaml',
      ]),
    );
    expect(paths.filter((path) => path.endsWith('.spec.ts') || path.startsWith('sdk/'))).toEqual(
      [],
    );
    expect(files.filter(({ content }) => content.includes('\r'))).toEqual([]);
  });

  it('installs exact versions, linked to the SDK and frozen to the seed in a checkout', () => {
    expect(existsSync(seedLockfile)).toBe(true);
    const files = readFiles();
    const { dependencies } = JSON.parse(files.get('package.json') ?? '{}') as {
      dependencies: Record<string, string>;
    };

    expect(dependencies.acme).toBe('link:./sdk');
    expect(dependencies['@modelcontextprotocol/sdk']).toBe('1.32.3');
    expect(files.get('pnpm-lock.yaml')).toContain(
      "      'acme':\n        specifier: link:./sdk\n        version: link:sdk\n",
    );
    const [install] = mcpConformanceDriver.prepareCommands(resolveInstalledPath, false);
    expect(install?.args).toEqual([
      'install',
      '--ignore-workspace',
      '--ignore-scripts',
      '--prefer-offline',
      '--frozen-lockfile',
    ]);
  });

  it('lets pnpm resolve the packages outside a checkout, and only from the store under --offline', () => {
    const [install] = installedDriver.prepareCommands(resolveInstalledPath, true);

    expect(readFiles(installedDriver).has('pnpm-lock.yaml')).toBe(false);
    expect(install?.args).toEqual([
      'install',
      '--ignore-workspace',
      '--ignore-scripts',
      '--offline',
    ]);
    expect(install?.cacheMissPattern?.test('ERR_PNPM_NO_OFFLINE_TARBALL  A package')).toBe(true);
  });

  it('compiles the SDK, the server and the driver, then asks for the pinned Deno', () => {
    const [, ...commands] = mcpConformanceDriver.prepareCommands(resolveInstalledPath, false);

    expect(commands.map(({ toolchain, args }) => [toolchain, args[1]])).toEqual([
      [ToolchainKind.nodePackage, 'sdk/tsconfig.build.json'],
      [ToolchainKind.nodePackage, 'sdk/packages/mcp-server/tsconfig.json'],
      [ToolchainKind.nodePackage, 'conformance/tsconfig.json'],
      [ToolchainKind.deno, "Deno.writeTextFileSync('build/deno-path.txt', Deno.execPath())"],
    ]);
    expect(mcpConformanceDriver.runCommand('root', 'http')).toEqual({
      command: join('root', 'build', 'conformance', 'mcp', 'driver.js'),
      toolchain: ToolchainKind.nodePackage,
      args: ['http'],
    });
  });
});
