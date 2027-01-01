import { spawn, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { stainlexVersion } from '@stainlex/core';
import type { Metafile } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildCliBundle } from '../../tools/bundle-cli.mjs';
import { releaseDependencyNames } from '../constants/release-package.constant.js';
import { BundleProject, type ILoadedModules } from './bundle-loading.spec-support.js';
import { AbandonedPage } from './status-without-admin.spec-support.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/**
 * Where the specs build: inside `apps/cli/release/`, so the bundle runs in place and its release
 * dependencies resolve from the checkout's `node_modules`, as they resolve beside an installed package.
 */
const releaseDirectory = fileURLToPath(new URL('../../release/', import.meta.url));

/** A Runscope export, whose scripts the import parses with the TypeScript compiler. */
const runscopeTests = join(repositoryRoot, 'test/fixtures/runscope/checkout-bucket/tests.json');

/**
 * Runs the bundle with Node.
 *
 * @param bundle - the bundle's path.
 * @param workingDirectory - where it runs.
 * @param args - the CLI's arguments.
 */
function runBundle(
  bundle: string,
  workingDirectory: string,
  ...args: string[]
): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [bundle, ...args], {
    cwd: workingDirectory,
    encoding: 'utf8',
  });
}

/**
 * Names what a process could still import: each `import()` in a chunk it loaded whose own chunk it did not load.
 *
 * @param metafile - what esbuild says of the bundle.
 * @param chunks - the chunks the process loaded, by file name.
 * @returns the source files behind those imports, by name, in order.
 */
function listLateImports({ outputs }: Metafile, chunks: readonly string[]): string[] {
  const byName = new Map(
    Object.entries(outputs).map(([path, output]) => [path.split('/').at(-1) ?? '', output]),
  );
  const late = chunks
    .flatMap((name) => byName.get(name)?.imports ?? [])
    .filter(({ kind, external }) => kind === 'dynamic-import' && external !== true)
    .map(({ path }) => path.split('/').at(-1) ?? '')
    .filter((name) => !chunks.includes(name))
    .map((name) => byName.get(name)?.entryPoint?.split('/').slice(-3).join('/') ?? name);
  return [...new Set(late)].sort();
}

/**
 * Finds a port that is free right now, by binding one and releasing it.
 *
 * @returns the port.
 */
async function findFreePort(): Promise<number> {
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  return typeof address === 'object' && address !== null ? address.port : 0;
}

/**
 * Runs the bundled Prism as the mock server for a spec until it prints its listening line, then sends
 * one request and stops it.
 *
 * @param prismEntry - the bundled Prism's path.
 * @param specPath - the spec it serves.
 * @returns the status of `GET /accounts/tego` with a bearer token.
 */
async function serveOnce(prismEntry: string, specPath: string): Promise<number> {
  const port = await findFreePort();
  const prism = spawn(process.execPath, [
    prismEntry,
    'mock',
    specPath,
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--multiprocess=false',
  ]);
  try {
    let output = '';
    for await (const chunk of prism.stdout) {
      output += String(chunk);
      if (output.includes('Prism is listening')) {
        break;
      }
    }
    const response = await fetch(`http://127.0.0.1:${port}/accounts/tego`, {
      headers: { authorization: 'Bearer x' },
    });
    return response.status;
  } finally {
    prism.kill();
  }
}

/** What only a build, `mcp`, the status page and an S3 store need: each is slow to load and holds megabytes. */
const partsOnCall = {
  generators: /packages\/targets\/[^/]+\/src\/services\//,
  ruff: /ruff-wasm-nodejs/,
  prettier: /node_modules\/prettier\//,
  typescript: /node_modules\/typescript\//,
  mcp: /@modelcontextprotocol/,
  s3: /@aws-sdk/,
  // Its smallest files, the words of an enum, are no load: the exit codes compare with one.
  status: /packages\/status[^/]*\/src\/(?!enums\/)/,
  statusAdmin: /packages\/status-server\//,
};

/**
 * What `status serve` leaves unloaded: each is where another command begins. A new name here is either such a command, or
 * something that a server which runs for months would load late, perhaps after an upgrade: load that in
 * `status-serve.wiring.ts`.
 */
const importsOfOtherCommands = [
  'core/src/generator.wiring.ts',
  'core/src/status-admin-client.wiring.ts',
  'core/src/status-backup.wiring.ts',
  'core/src/status-doctor.wiring.ts',
  'core/src/status-emergency.wiring.ts',
  'core/src/status-init.wiring.ts',
  'core/src/status-publish.wiring.ts',
  'core/src/status-restore.wiring.ts',
  'core/src/statuspage-import.wiring.ts',
  'monitor/src/runscope-import.wiring.ts',
  'src/services/mcp-server.service.ts',
  'src/services/preview-folder.function.ts',
  'status-runners/src/index.ts',
];

/** Names the parts on call that a command loaded. */
const listPartsLoaded = ({ sources }: ILoadedModules): string[] =>
  Object.entries(partsOnCall)
    .filter(([, pattern]) => sources.some((source) => pattern.test(source)))
    .map(([name]) => name);

/** Lists the scripts of a bundle, `stainlex.mjs` and its chunks. */
const listScripts = (directory: string): string[] =>
  readdirSync(join(directory, 'dist')).filter((name) => /\.[cm]?js$/.test(name));

describe('bundle-cli', () => {
  let outDirectory: string;
  let bundle: string;
  let metafile: Metafile;

  beforeAll(async () => {
    mkdirSync(releaseDirectory, { recursive: true });
    outDirectory = mkdtempSync(join(releaseDirectory, '.spec-'));
    bundle = join(outDirectory, 'dist', 'stainlex.mjs');
    metafile = await buildCliBundle(outDirectory, releaseDependencyNames);
  }, 120_000);

  afterAll(() => {
    rmSync(outDirectory, { recursive: true, force: true });
  });

  it('writes dist/stainlex.mjs with a node shebang, and its chunks beside it', () => {
    const scripts = listScripts(outDirectory);

    expect(scripts).toContain('stainlex.mjs');
    expect(scripts.some((name) => /^generator\.wiring-[A-Z0-9]+\.mjs$/.test(name))).toBe(true);
    expect(readFileSync(bundle, 'utf8').split('\n')[0]).toBe('#!/usr/bin/env node');
  });

  it('ships every asset path the CLI reads', () => {
    const shipped = [
      'ruff_wasm_bg.wasm',
      'web-tree-sitter.wasm',
      'tree/merge-grammars/tree-sitter-typescript.wasm',
      'tree/merge-grammars/tree-sitter-python.wasm',
      'tree/merge-grammars/tree-sitter-go.wasm',
      'tree/packages/monitor/sandbox/runscope-shim.ts',
      'tree/packages/monitor/sandbox/deno-ambient.d.ts',
      'tree/packages/monitor-runners/dist/runtime/aws-lambda/index.mjs',
      'tree/packages/monitor-runners/dist/runtime/cloudflare-workers/index.mjs',
      'tree/packages/status/templates/compose.yml',
      'tree/packages/conformance/scenarios',
      'tree/packages/conformance/fixtures',
      'tree/packages/surface/readers/read_surface.py',
      'tree/packages/targets/docs/runtime',
      'tree/packages/targets/go/runtime',
      'tree/packages/targets/go/conformance/main.go',
      'tree/packages/targets/python/runtime',
      'tree/packages/targets/python/conformance/driver.py',
      'tree/packages/targets/typescript/runtime/src',
      'tree/packages/targets/typescript/conformance/src',
    ];
    const templates = join('packages', 'monitor', 'templates');

    expect(shipped.filter((path) => !existsSync(join(outDirectory, 'dist', path)))).toEqual([]);
    expect(readdirSync(join(outDirectory, 'dist', 'tree', templates))).toEqual(
      readdirSync(join(repositoryRoot, templates)),
    );
    expect(existsSync(join(outDirectory, 'dist', 'tree/packages/conformance/.fixtures'))).toBe(
      false,
    );
  });

  it('bundles Prism into dist/tree/prism/prism.cjs, which serves a spec with no @scarf/scarf beside it', async () => {
    const prismEntry = join(outDirectory, 'dist', 'tree', 'prism', 'prism.cjs');
    const status = await serveOnce(
      prismEntry,
      join(repositoryRoot, 'packages/conformance/fixtures/basic/openapi.yml'),
    );

    expect(status).toBe(200);
    expect(readFileSync(prismEntry, 'utf8')).not.toMatch(/require\(["']@scarf\/scarf/);
    expect(releaseDependencyNames).not.toContain('@stoplight/prism-cli');
  }, 60_000);

  describe('loads what a command needs', () => {
    let project: BundleProject;

    beforeAll(async () => {
      project = new BundleProject(bundle);
      await project.open();
    });

    afterAll(() => project.close());

    it.each([
      { args: ['--version'], loaded: [] },
      { args: ['--help'], loaded: [] },
      { args: ['schema'], loaded: [] },
      { args: ['explain', 'targets.python'], loaded: [] },
      // Any `status` on the command line loads the commands of the status page, this one for nothing.
      { args: ['workspace', 'status'], loaded: ['status'] },
      // The check reads the SDK model, and still no generator is loaded.
      { args: ['monitor', 'run'], loaded: [] },
      {
        args: ['monitor', 'import', 'runscope', runscopeTests, '--out', 'imported'],
        loaded: ['typescript'],
      },
      { args: ['lint'], loaded: ['generators', 'ruff', 'prettier', 'typescript'] },
    ])('$args loads $loaded', async ({ args, loaded }) => {
      const loads = await project.run(...args);

      expect(loads.exitCode, loads.stderr).toBe(0);
      expect(loads.sources).toContain('src/main.ts');
      expect(listPartsLoaded(loads)).toEqual(loaded);
    });

    it('opens an incident without the admin, loading neither the admin nor a generator', async () => {
      const page = await AbandonedPage.open();
      try {
        const loads = await project.runIn(
          page.folder,
          ...[
            'status',
            'incident',
            'open',
            'Payments fail',
            '--without-admin',
            '--dry-run',
            '--store',
            './page',
          ],
        );

        expect(loads.exitCode, loads.stderr).toBe(0);
        expect(listPartsLoaded(loads)).toEqual(['status']);
        expect(loads.sources.some((path) => path.endsWith('emergency-publish.service.ts'))).toBe(
          true,
        );
      } finally {
        await page.close();
      }
    });

    it('says that stainlex was replaced when a chunk of the status page is gone', async () => {
      const run = await project.withoutChunk(/^status\.wiring-/, () =>
        project.run('status', 'incident', 'open', 'Payments fail', '--without-admin'),
      );

      expect(run.exitCode).toBe(3);
      expect(run.stderr).toContain('stainlex was replaced while it was running. Restart it.');
    });

    it('loads nothing after status serve has opened its database', async () => {
      const loads = await project.serveStatusPage(await findFreePort());

      expect(listPartsLoaded(loads)).toEqual(['s3', 'status', 'statusAdmin']);
      expect(loads.afterFirstWork).toEqual([]);
      expect(listLateImports(metafile, loads.chunks)).toEqual(importsOfOtherCommands);
    });

    it('serves mcp from the bundle: lists the tools and lints', async () => {
      const session = await project.startMcp();
      try {
        const tools = await session.listTools();
        const lint = await session.callTool('lint', {});

        expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining(['lint', 'build']));
        expect(lint.isError, JSON.stringify(lint.content)).toBe(false);
        expect(lint._meta).toMatchObject({ 'stainlex/exitCode': 0 });
      } finally {
        expect(await session.close()).toBe(0);
      }
    });

    it('builds an SDK from the bundle, with a Prettier parser of its own chunk', async () => {
      const build = await project.run('build', '--skip-tests');

      expect(build.exitCode, build.stderr).toBe(0);
      expect(build.sources.some((source) => source.includes('prettier/plugins/typescript'))).toBe(
        true,
      );
    });

    it.each([
      { chunk: /^generator\.wiring-/, tool: 'lint' },
      { chunk: /^typescript-/, tool: 'build' },
    ])('says that stainlex was replaced when $chunk is gone from under mcp', async (row) => {
      const session = await project.startMcp();
      try {
        const result = await project.withoutChunk(row.chunk, () => session.callTool(row.tool, {}));

        expect(result.isError).toBe(true);
        expect(result.content).toContainEqual({
          type: 'text',
          text: 'error: stainlex was replaced while it was running. Restart it.\n',
        });
        expect(result._meta).toMatchObject({ 'stainlex/exitCode': 3 });
      } finally {
        await session.close();
      }
    });

    it('loads nothing after monitor daemon has read its first check', async () => {
      const loads = await project.runUntilHistoryIsWritten(['monitor', 'daemon']);

      expect(project.requests).toContain('GET /cards');
      expect(listPartsLoaded(loads)).toEqual(['s3']);
      expect(loads.afterFirstWork).toEqual([]);
    });

    it('loads nothing after monitor serve has read its first check', async () => {
      const port = await findFreePort();
      const loads = await project.runUntilHistoryIsWritten(
        ['monitor', 'serve', '--port', String(port)],
        () => fetch(`http://127.0.0.1:${port}/run`, { method: 'POST' }).catch(() => undefined),
      );

      expect(project.requests).toContain('GET /cards');
      expect(listPartsLoaded(loads)).toEqual(['s3']);
      expect(loads.afterFirstWork).toEqual([]);
    });
  });

  it('runs --version and monitor init --target github from the bundle', () => {
    const projectDirectory = mkdtempSync(join(tmpdir(), 'stainlex-cli-bundle-'));
    try {
      mkdirSync(join(projectDirectory, 'monitors'));
      const version = runBundle(bundle, projectDirectory, '--version');
      const init = runBundle(bundle, projectDirectory, 'monitor', 'init', '--target', 'github');

      expect(version.stderr).toBe('');
      expect(version.stdout.trim()).toBe(stainlexVersion);
      expect(init.status, init.stderr).toBe(0);
      expect(existsSync(join(projectDirectory, '.github/workflows/stainlex-monitor.yml'))).toBe(
        true,
      );
    } finally {
      rmSync(projectDirectory, { recursive: true, force: true });
    }
  });

  it('writes the same bundle bytes twice', async () => {
    const secondDirectory = mkdtempSync(join(releaseDirectory, '.spec-'));
    try {
      await buildCliBundle(secondDirectory, releaseDependencyNames);

      expect(listScripts(secondDirectory)).toEqual(listScripts(outDirectory));
      for (const script of [...listScripts(outDirectory), join('tree', 'prism', 'prism.cjs')]) {
        expect(
          readFileSync(join(secondDirectory, 'dist', script)).equals(
            readFileSync(join(outDirectory, 'dist', script)),
          ),
          script,
        ).toBe(true);
      }
    } finally {
      rmSync(secondDirectory, { recursive: true, force: true });
    }
  }, 120_000);
});
