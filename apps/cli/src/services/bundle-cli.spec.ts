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

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/**
 * Where the specs build: inside `apps/cli/release/`, so the bundle runs in place and its release
 * dependencies resolve from the checkout's `node_modules`, as they resolve beside an installed package.
 */
const releaseDirectory = fileURLToPath(new URL('../../release/', import.meta.url));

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
 * Lists the files a bundle runs as soon as it starts: those that are reached without an `import()`.
 *
 * @param metafile - what esbuild says of the bundle.
 * @param entry - the file it starts with.
 * @returns the paths of the files.
 */
function listLoadedAtStart({ inputs }: Metafile, entry: string): string[] {
  const loaded = new Set([entry]);
  for (const path of loaded) {
    const imports = inputs[path]?.imports ?? [];
    imports
      .filter(({ kind }) => kind !== 'dynamic-import')
      .forEach((imported) => loaded.add(imported.path));
  }
  return [...loaded];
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

  it('writes one dist/stainlex.mjs with a node shebang', () => {
    const scripts = readdirSync(join(outDirectory, 'dist')).filter((name) =>
      /\.[cm]?js$/.test(name),
    );

    expect(scripts).toEqual(['stainlex.mjs']);
    expect(readFileSync(bundle, 'utf8').split('\n')[0]).toBe('#!/usr/bin/env node');
  });

  it('starts with what writes to the status page without the admin, and without the admin', () => {
    // An `import()` of the admin is inlined too, but runs only for a command that asks for it (F50, task 1738).
    const loaded = listLoadedAtStart(metafile, 'src/main.ts');
    expect(loaded.filter((path) => path.includes('packages/status-server/'))).toEqual([]);
    expect(loaded.some((path) => path.endsWith('emergency-publish.service.ts'))).toBe(true);
    const writer = Object.keys(metafile.inputs).find((path) =>
      path.endsWith('packages/status/src/index.ts'),
    );
    const reached = listLoadedAtStart(metafile, writer ?? '');
    expect(reached.length).toBeGreaterThan(100);
    expect(reached.filter((path) => path.includes('packages/status-'))).toEqual([]);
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

      for (const script of ['stainlex.mjs', join('tree', 'prism', 'prism.cjs')]) {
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
