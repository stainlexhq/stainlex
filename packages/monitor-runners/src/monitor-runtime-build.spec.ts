import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  MonitorBundleTarget,
  PrecompiledValidatorBuilderService,
  renderMonitorDataModule,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  buildMonitorRuntimes,
  buildWorkersRuntime,
  scanWorkersRuntime,
} from '../tools/bundle-monitor-runtimes.mjs';
import type * as WorkersEntry from './cloudflare-workers.entry.js';
import type * as AjvHelpersEntry from './fixtures/ajv-helpers.entry.js';
import { InMemoryD1Database } from './services/in-memory-d1.spec-support.js';
import { InMemoryR2Bucket } from './services/in-memory-r2.spec-support.js';
import { buildSpecCheckFile } from './services/spec-check-file.spec-support.js';

const fixturesDirectory = fileURLToPath(new URL('./fixtures/', import.meta.url));
const runtimeTargets = ['aws-lambda', 'cloudflare-workers'];
const directories: string[] = [];

/** Makes a scratch directory that the next `afterEach` removes. */
async function createScratchDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'monitor-runtimes-'));
  directories.push(directory);
  return directory;
}

/** Narrows the imported runtime of `fixtures/ajv-helpers.entry.ts` to that entry's exports. */
function isAjvHelpersRuntime(value: unknown): value is typeof AjvHelpersEntry {
  return typeof value === 'object' && value !== null && 'default' in value;
}

/**
 * Builds a fixture entry as a Workers runtime and expects the build to fail.
 *
 * @param entryName - the fixture entry's file name.
 * @param finding - what the failure must name.
 */
async function expectWorkersBuildToFail(entryName: string, finding: RegExp): Promise<void> {
  const outFile = join(await createScratchDirectory(), 'index.mjs');
  await expect(buildWorkersRuntime(join(fixturesDirectory, entryName), outFile)).rejects.toThrow(
    finding,
  );
}

/** Narrows the imported Workers runtime to the entry's exports. */
function isWorkersRuntime(value: unknown): value is typeof WorkersEntry {
  return typeof value === 'object' && value !== null && 'default' in value;
}

/** Writes a bundle's data module, with the real pre-compiled validators, beside a built runtime. */
async function writeDataModule(
  runtimeDirectory: string,
  target: MonitorBundleTarget,
  checks: string[],
): Promise<void> {
  const dataModule = renderMonitorDataModule({
    target,
    cliVersion: '1.2.3',
    files: checks.map((text, index) => ({ path: `monitors/check-${index}.monitor.yml`, text })),
    apiModel: null,
    validatorFactorySource: new PrecompiledValidatorBuilderService().build([]).factorySource,
    hasScripts: false,
  });
  await writeFile(join(runtimeDirectory, 'monitor-data.mjs'), dataModule);
}

/** Imports a built runtime module by its path. */
async function importRuntime(path: string): Promise<unknown> {
  const runtime: unknown = await import(pathToFileURL(path).href);
  return runtime;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true })));
});

describe('the monitor runtime build', () => {
  it('fails the build on a node: import in the Workers runtime', async () => {
    await expectWorkersBuildToFail('node-import.entry.ts', /imports the Node built-in "node:path"/);
  });

  it("fails the build on a bundled CommonJS module's require of a Node built-in", async () => {
    await expectWorkersBuildToFail('cjs-require.entry.ts', /imports the Node built-in "fs"/);
    await expectWorkersBuildToFail('cjs-require.entry.ts', /calls __require\(\)/);
  });

  it('fails the build on the Node process global', async () => {
    await expectWorkersBuildToFail('process-global.entry.ts', /names process/);
  });

  it('passes Buffer named only in a comment or a message, and fails it named in code', () => {
    const prose = [
      '// Buffer inherits from Uint8Array',
      '/* Returns a Buffer in node */',
      'onError("This environment does not support binary tags; either Buffer or atob is required");',
    ].join('\n');

    expect(scanWorkersRuntime(prose)).toEqual([]);
    expect(scanWorkersRuntime(`${prose}\nconst bytes = Buffer.from(text);`)).toEqual([
      'names Buffer, which Workers has not got without nodejs_compat',
    ]);
    expect(scanWorkersRuntime('const read = globalThis["process"];')).toEqual([
      'names process, which Workers has not got without nodejs_compat',
    ]);
  });

  it('fails Node globals that a template, a regex or a quote inside one would hide from a text scan', () => {
    // `${` is built from `dollar`, so these stay plain strings of the runtime text under test.
    const dollar = '$';
    const hidden = [
      { code: `const u = \`https://${dollar}{process.env.HOST}/x\`;`, name: 'process' },
      { code: 'fetch(`http://h/`); const b = Buffer.from(x);', name: 'Buffer' },
      { code: `\`it's ${dollar}{process.version} isn't\`;`, name: 'process' },
      { code: "s.split(/'/).join(' ') && process.exit(' ');", name: 'process' },
      { code: 'if (/"/.test(s) && Buffer.isBuffer(s)) f(" ");', name: 'Buffer' },
      { code: String.raw`const re = /\/\//; const p = process.env;`, name: 'process' },
    ];

    for (const { code, name } of hidden) {
      expect(scanWorkersRuntime(code)).toEqual([
        `names ${name}, which Workers has not got without nodejs_compat`,
      ]);
    }
    expect(scanWorkersRuntime("const re = /[/*]/; eval('x'); const z = /*/;")).toContain(
      'calls eval(), which Workers refuses',
    );
  });

  it('fails Node globals and Function read as members of a global object', () => {
    const findings = {
      process: 'names process, which Workers has not got without nodejs_compat',
      Buffer: 'names Buffer, which Workers has not got without nodejs_compat',
      eval: 'calls eval(), which Workers refuses',
      newFunction: 'calls new Function, which Workers refuses',
    };
    const throughGlobals = [
      { code: 'const p = globalThis.process;', finding: findings.process },
      { code: 'const p = globalThis?.process;', finding: findings.process },
      { code: 'const b = self.Buffer;', finding: findings.Buffer },
      { code: 'globalThis.eval("1");', finding: findings.eval },
      { code: 'const run = globalThis.Function("return 1");', finding: findings.newFunction },
      { code: 'const run = new self.Function("return 1");', finding: findings.newFunction },
      { code: 'const run = global.Function;', finding: findings.newFunction },
      { code: 'const run = window.Function;', finding: findings.newFunction },
    ];

    for (const { code, finding } of throughGlobals) {
      expect(scanWorkersRuntime(code)).toEqual([finding]);
    }
  });

  it('passes a name that only contains or calls a method called process', () => {
    expect(scanWorkersRuntime('const processor = queue.process(job); processor.run();')).toEqual(
      [],
    );
  });

  it('builds the same runtime bytes twice', async () => {
    const first = await createScratchDirectory();
    const second = await createScratchDirectory();

    await buildMonitorRuntimes(first);
    await buildMonitorRuntimes(second);

    for (const target of runtimeTargets) {
      const firstBytes = await readFile(join(first, target, 'index.mjs'));
      const secondBytes = await readFile(join(second, target, 'index.mjs'));
      expect(firstBytes.equals(secondBytes)).toBe(true);
      expect(firstBytes.includes('\r')).toBe(false);
    }
  });

  it('bundles the SMTP transport into the Lambda runtime and keeps it out of the Workers runtime', async () => {
    const outDirectory = await createScratchDirectory();
    await buildMonitorRuntimes(outDirectory);

    const lambda = await readFile(join(outDirectory, 'aws-lambda', 'index.mjs'), 'utf8');
    const workers = await readFile(join(outDirectory, 'cloudflare-workers', 'index.mjs'), 'utf8');
    expect(lambda).toContain('is not a plain smtp:// or smtps:// URL');
    expect(workers).not.toContain('is not a plain smtp:// or smtps:// URL');
  });

  it('resolves the Ajv runtime helpers inside the Workers runtime', async () => {
    const outDirectory = await createScratchDirectory();
    const outFile = join(outDirectory, 'index.mjs');
    await buildWorkersRuntime(join(fixturesDirectory, 'ajv-helpers.entry.ts'), outFile);
    await copyFile(
      join(fixturesDirectory, 'monitor-data.mjs'),
      join(outDirectory, 'monitor-data.mjs'),
    );

    const runtime = await importRuntime(outFile);

    // Ajv's helpers carry their own `require("ajv/…")` text as a string for its code generator; only a module load
    // of Ajv would need a `node_modules` the runtime does not have.
    expect(await readFile(outFile, 'utf8')).not.toMatch(
      /(?:\bfrom\s*|\bimport\(\s*|(?<!['"])\brequire\(\s*)["']ajv/,
    );
    expect(isAjvHelpersRuntime(runtime)).toBe(true);
    if (isAjvHelpersRuntime(runtime)) {
      const { validateCheckFile } = runtime.default;
      expect(validateCheckFile('a\u{1F600}', ['a', 'b'])).toBe(true);
      expect(validateCheckFile('abc', ['a', 'b'])).toBe(false);
      expect(validateCheckFile('a', ['b', 'a'])).toBe(false);
    }
  });

  it('exports only the handler from each runtime', async () => {
    const outDirectory = await createScratchDirectory();
    await buildMonitorRuntimes(outDirectory);
    await writeDataModule(
      join(outDirectory, 'cloudflare-workers'),
      MonitorBundleTarget.cloudflareWorkers,
      [],
    );
    await writeDataModule(join(outDirectory, 'aws-lambda'), MonitorBundleTarget.awsLambda, []);
    vi.stubEnv('STAINLEX_MONITOR_BUCKET', 'monitor-bucket');
    const lambda = await importRuntime(join(outDirectory, 'aws-lambda', 'index.mjs'));
    const workers = await importRuntime(join(outDirectory, 'cloudflare-workers', 'index.mjs'));

    expect(Object.keys(lambda ?? {})).toEqual(['handler']);
    expect(Object.keys(workers ?? {})).toEqual(['default']);
  });

  it('runs a cron trigger from the built Workers runtime over D1 and R2, with no Node-only module', async () => {
    const server = createServer((_request, response) => response.end('ok'));
    await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    const outDirectory = await createScratchDirectory();
    await buildMonitorRuntimes(outDirectory);
    const runtimeDirectory = join(outDirectory, 'cloudflare-workers');
    await writeDataModule(runtimeDirectory, MonitorBundleTarget.cloudflareWorkers, [
      buildSpecCheckFile({ name: 'a', url: `http://127.0.0.1:${port}/ok` }),
    ]);
    const database = new InMemoryD1Database();
    const bucket = new InMemoryR2Bucket();
    const waited: Array<Promise<void>> = [];

    const runtime = await importRuntime(join(runtimeDirectory, 'index.mjs'));
    expect(isWorkersRuntime(runtime)).toBe(true);
    if (isWorkersRuntime(runtime)) {
      runtime.default.scheduled(
        { cron: '* * * * *', type: 'scheduled', scheduledTime: 0 },
        { STAINLEX_MONITOR_DB: database, STAINLEX_MONITOR_REPORT_BUCKET: bucket },
        { waitUntil: (promise) => waited.push(promise.then(() => undefined)) },
      );
    }
    await Promise.all(waited).finally(() => server.close());

    expect(waited).toHaveLength(1);
    expect(database.document).toContain('"passed"');
    expect(database.leaseHolder).toMatch(/^Cloudflare Workers-/);
    expect(database.leaseExpiresAt).toBe(0);
    expect([...bucket.objects.keys()]).toEqual([expect.stringMatching(/^reports\/.+\.html$/)]);
    const runtimeBytes = (await stat(join(runtimeDirectory, 'index.mjs'))).size;
    expect(runtimeBytes).toBeLessThan(64 * 1024 * 1024);
    const runtimeText = await readFile(join(runtimeDirectory, 'index.mjs'), 'utf8');
    expect(runtimeText).toContain('from "./monitor-data.mjs"');
    expect(runtimeText).not.toMatch(
      /ajv-compiling|runscope-test-export|script-shim-result|monitor-daemon/,
    );
  });
});
