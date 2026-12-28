import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { IToolchainLockfile } from '../interfaces/i-toolchain-lockfile.js';

const bundler = fileURLToPath(new URL('../../tools/bundle-action.mjs', import.meta.url));
const shipAssets = pathToFileURL(
  fileURLToPath(new URL('../../../../tools/lib/ship-assets.mjs', import.meta.url)),
).href;

function runNode(...args: string[]): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, args, { encoding: 'utf8' });
}

describe('bundle-action', () => {
  let outDirectory: string;

  beforeAll(() => {
    outDirectory = mkdtempSync(join(tmpdir(), 'stainlex-action-bundle-'));
    const bundled = runNode(bundler, '--out', outDirectory);
    expect(bundled.status, bundled.stderr).toBe(0);
  }, 120_000);

  afterAll(() => {
    rmSync(outDirectory, { recursive: true, force: true });
  });

  it('ships the bundle, the Ruff binary and the files core reads from import.meta.url', () => {
    const shipped = [
      'main.mjs',
      'ruff_wasm_bg.wasm',
      'web-tree-sitter.wasm',
      'tree/merge-grammars/tree-sitter-typescript.wasm',
      'tree/merge-grammars/tree-sitter-python.wasm',
      'tree/merge-grammars/tree-sitter-go.wasm',
      'tree/packages/conformance/scenarios',
      'tree/packages/conformance/fixtures',
      'tree/packages/surface/readers/read_surface.py',
      'tree/packages/targets/docs/runtime',
      'tree/packages/targets/go/runtime',
      'tree/packages/targets/go/conformance/main.go',
      'tree/packages/targets/python/runtime',
      'tree/packages/targets/python/conformance/driver.py',
      'tree/packages/targets/typescript/runtime/.prettierrc.json',
      'tree/packages/targets/typescript/runtime/src',
      'tree/packages/targets/typescript/runtime/tests',
      'tree/packages/targets/typescript/conformance/src',
    ];

    expect(shipped.filter((path) => !existsSync(join(outDirectory, path)))).toEqual([]);
  });

  // M6 task 596, fix round 2 (I2): the toolchain project the action installs with `npm ci`.
  it('ships the check toolchain project, every package pinned to its tested version and integrity', () => {
    const lockfile = JSON.parse(
      readFileSync(join(outDirectory, 'check-toolchain', 'package-lock.json'), 'utf8'),
    ) as IToolchainLockfile;
    const project = lockfile.packages[''];
    const entries = Object.entries(lockfile.packages).filter(([path]) => path !== '');

    expect(lockfile.lockfileVersion).toBe(3);
    expect(project?.dependencies).toMatchObject({ typescript: '5.9.3', jest: '29.7.0' });
    expect(readFileSync(join(outDirectory, 'check-toolchain', 'package.json'), 'utf8')).toContain(
      '"@stoplight/prism-cli": "5.16.0"',
    );
    for (const [name, version] of Object.entries(project?.dependencies ?? {})) {
      expect(lockfile.packages[`node_modules/${name}`]?.version).toBe(version);
    }
    expect(entries.length).toBeGreaterThan(100);
    expect(entries.filter(([, entry]) => !(entry.integrity ?? '').startsWith('sha512-'))).toEqual(
      [],
    );
    expect(entries.filter(([, entry]) => entry.resolved !== undefined)).toEqual([]);
    expect(lockfile.packages['node_modules/fsevents']).toMatchObject({
      optional: true,
      os: ['darwin'],
    });
  });

  it('does not ship the conformance fixtures that are built at run time', () => {
    expect(existsSync(join(outDirectory, 'tree/packages/conformance/.fixtures'))).toBe(false);
  });

  it('points a workspace module at its place under the shipped tree', () => {
    const bundle = readFileSync(join(outDirectory, 'main.mjs'), 'utf8');

    expect(bundle).toContain(
      'new URL("./tree/packages/targets/go/src/services/go-runtime-files.service.ts", import.meta.url).href',
    );
    expect(bundle).toContain(
      'new URL("./tree/packages/conformance/src/constants/conformance-paths.constant.ts", import.meta.url).href',
    );
  });

  it('fails loudly when the bundle has no Ruff module to ship the binary for', () => {
    const failed = runNode(
      '--input-type=module',
      '--eval',
      `import { copySideAssets } from ${JSON.stringify(shipAssets)};
       await copySideAssets('/package', '/out', ['src/main.ts']);`,
    );

    expect(failed.status).not.toBe(0);
    expect(failed.stderr).toContain('The bundle has no ruff_wasm.js');
  });
});
