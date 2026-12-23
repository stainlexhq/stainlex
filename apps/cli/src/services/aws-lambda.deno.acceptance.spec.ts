import { chmodSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createScriptedServer,
  ScriptedAction,
  type IScriptedServerHandle,
} from '@stainlex/monitor/test-support';
import { runnerEnvironmentVariables } from '@stainlex/monitor-runners';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  buildLambdaAcceptanceBundle,
  buildScratchRuntimes,
  importBundledHandler,
  startS3Endpoint,
  stubS3Environment,
} from './aws-lambda-acceptance.spec-support.js';

/** The checkout, where `pnpm seed:deno` (task 911) puts Deno and its cache. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const seededDeno = join(repositoryRoot, '.cache', 'deno', 'deno');
const seededDenoDirectory = join(repositoryRoot, '.cache', 'deno-dir');

/** The scripted check fixture: its `before` script sets the variable its request path reads. */
const scriptedChecks = fileURLToPath(
  new URL('../../../../test/fixtures/monitor-runners/aws-lambda/scripted/', import.meta.url),
);

/**
 * `monitor bundle` refuses a Deno that is not a Linux x86-64 executable (M16 task 1011), so a scripted Lambda bundle can
 * only be built on a Linux x64 host: this spec is skipped elsewhere, and runs in Linux CI.
 */
const isLinuxX64 = process.platform === 'linux' && process.arch === 'x64';

/** Root ignores file modes, so a layer made read-only with `chmod` would still be writable: the proof needs a user. */
const isRoot = process.getuid?.() === 0;

const bucket = 'acceptance-bucket';
const readOnlyDirectoryMode = 0o555;
const readOnlyFileMode = 0o444;
const executableMode = 0o555;
const writableMode = 0o755;
const stops: Array<() => Promise<void>> = [];

/**
 * Sets a mode on a directory and everything under it: children before parents, so a read-only directory never blocks
 * its own listing.
 *
 * @param directory - the root.
 * @param directoryMode - the mode of each directory.
 * @param fileMode - the mode of each file.
 */
function setModes(directory: string, directoryMode: number, fileMode: number): void {
  const entries = readdirSync(directory, { recursive: true, withFileTypes: true });
  for (const entry of entries.filter((candidate) => candidate.isFile())) {
    chmodSync(join(entry.parentPath, entry.name), fileMode);
  }
  for (const entry of entries.filter((candidate) => candidate.isDirectory()).reverse()) {
    chmodSync(join(entry.parentPath, entry.name), directoryMode);
  }
  chmodSync(directory, directoryMode);
}

let scratchRoot = '';
let runtimeDirectory = '';
let layerDirectory = '';
let target: IScriptedServerHandle;

describe.skipIf(!isLinuxX64 || isRoot)(
  'the AWS Lambda runner with scripts (F48, M16 task 1023; skipped unless the host is Linux x64, as monitor bundle refuses another Deno, and not root, as root writes a chmod read-only layer)',
  () => {
    beforeAll(async () => {
      scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-m16-aws-deno-acceptance-'));
      runtimeDirectory = await buildScratchRuntimes(scratchRoot);
      target = await createScriptedServer().start([
        {
          method: 'GET',
          path: '/items/7',
          responses: [{ action: ScriptedAction.respond, status: 200, body: {} }],
        },
      ]);
      stops.push(() => target.stop());
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    afterAll(async () => {
      await Promise.all(stops.splice(0).map((stop) => stop()));
      if (layerDirectory !== '') {
        setModes(layerDirectory, writableMode, writableMode);
      }
      rmSync(scratchRoot, { recursive: true, force: true });
    });

    it('m16-aws-acceptance-2', async () => {
      const bundle = await buildLambdaAcceptanceBundle({
        scratchRoot,
        runtimeDirectory,
        fixtureDirectory: scriptedChecks,
        origins: { PRIMARY_ORIGIN: target.origin },
        name: 'scripted-bundle',
        deno: { binary: seededDeno, directory: seededDenoDirectory },
      });
      layerDirectory = join(bundle.directory, 'layer');
      setModes(layerDirectory, readOnlyDirectoryMode, readOnlyFileMode);
      chmodSync(join(layerDirectory, 'bin', 'deno'), executableMode);
      const denoDirectory = join(layerDirectory, 'deno-dir');
      const s3 = await startS3Endpoint();
      stops.push(() => s3.stop());
      stubS3Environment(s3.origin, bucket, {
        [runnerEnvironmentVariables.denoToolchain]: join(layerDirectory, 'bin', 'deno'),
      });
      const handler = await importBundledHandler(bundle.directory);

      const summary = await handler();

      expect(bundle.outcome.summary?.scripts).toBe(1);
      expect(summary).toEqual({
        checks: 1,
        failed: 0,
        messagesSent: 0,
        deliveriesFailed: 0,
        isLeaseHeld: false,
      });
      expect(target.listRecordedRequests().map(({ path }) => path)).toEqual(['/items/7']);
      expect(() => writeFileSync(join(denoDirectory, 'probe'), 'x')).toThrow();
    });
  },
);
