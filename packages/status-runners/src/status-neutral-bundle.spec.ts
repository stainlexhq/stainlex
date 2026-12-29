import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { buildWorkersRuntime } from '../../monitor-runners/tools/bundle-monitor-runtimes.mjs';

const fixturesDirectory = fileURLToPath(new URL('./fixtures/', import.meta.url));
const directories: string[] = [];

/**
 * Bundles a fixture entry as the Workers runner is bundled: the build fails on a Node built-in, or on a Node global.
 *
 * @param entryName - the fixture entry's file name.
 * @returns the bundled text.
 */
async function bundleForWorkers(entryName: string): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'status-bundle-'));
  directories.push(directory);
  const outFile = join(directory, 'index.mjs');
  await buildWorkersRuntime(join(fixturesDirectory, entryName), outFile);
  return readFile(outFile, 'utf8');
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe('the status packages in a runtime without node: (F50, task 1720)', () => {
  it('bundles the status and status-server packages', async () => {
    const bundle = await bundleForWorkers('status-neutral.entry.ts');

    expect(bundle).toContain('createStatusModule');
    expect(bundle).toContain('createStatusServerModule');
  });

  it('bundles a value of the monitor root export and drops the rest', async () => {
    const bundle = await bundleForWorkers('monitor-drawing.entry.ts');

    expect(bundle).toContain('runnerLabels');
    expect(bundle).not.toContain('MonitorRunService');
  });
});
