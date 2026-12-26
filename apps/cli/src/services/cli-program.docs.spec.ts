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
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore } from '@stainlex/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** What a build and a server start may take on a loaded machine. */
const patience = { timeout: 120_000, interval: 100 };

/**
 * A stand-in for Astro's command line: a server with a child of its own, as a bundler has. It writes both
 * process ids and its arguments, and runs until it is killed.
 */
const fakeAstro = `
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
writeFileSync('server.json', JSON.stringify({ pids: [process.pid, child.pid], args: process.argv.slice(2) }));
console.log('ready on http://localhost:4321/');
setInterval(() => {}, 1000);
`;

/**
 * `stainlex docs` (M20 task 1555) through the real pipeline, in a folder with a space, with a stand-in for
 * the site's Astro. It starts processes and waits for them, so it is a `unit-process` spec.
 */
describe('stainlex docs', () => {
  let workspace = '';
  let sitePath = '';
  let reporter = new CapturingReporter();
  let hostProcess = new FakeHostProcess();

  function runDocs(args: readonly string[] = []): Promise<ExitCode> {
    return new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      hostProcess,
    ).run(['node', 'stainlex', 'docs', ...args], workspace);
  }

  function edit(path: string, change: (text: string) => string): void {
    writeFileSync(join(workspace, path), change(readFileSync(join(workspace, path), 'utf8')));
  }

  function readServer(): { pids: number[]; args: string[] } {
    return JSON.parse(readFileSync(join(sitePath, 'server.json'), 'utf8')) as {
      pids: number[];
      args: string[];
    };
  }

  function isRunning(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  function installFakeAstro(): void {
    const script = join(sitePath, 'node_modules/astro/bin/astro.mjs');
    mkdirSync(dirname(script), { recursive: true });
    writeFileSync(script, fakeAstro);
  }

  beforeEach(() => {
    workspace = join(mkdtempSync(join(tmpdir(), 'stainlex docs ')), 'my api');
    cpSync(fixtureDirectory, workspace, { recursive: true });
    sitePath = join(workspace, 'docs site');
    edit('stainlex.yml', (text) => replaceOnce(text, 'targets:\n', 'targets:\n  docs: {}\n'));
    writeFileSync(
      join(workspace, '.stainlex/workspace.json'),
      JSON.stringify({
        openapi_spec: '../openapi.yml',
        stainless_config: '../stainlex.yml',
        targets: { docs: { output_path: '../docs site' } },
      }),
    );
    reporter = new CapturingReporter();
    hostProcess = new FakeHostProcess();
  });

  afterEach(() => {
    rmSync(dirname(workspace), { recursive: true, force: true, maxRetries: 10 });
  });

  it.each([
    ['SIGINT', ExitCode.interrupted],
    ['SIGHUP', ExitCode.terminated],
  ])(
    'rebuilds src/stainlex on a spec change and leaves guides alone, and ends the server with its children on %s',
    async (signal, expectedCode) => {
      installFakeAstro();
      const running = runDocs();
      await vi.waitUntil(() => existsSync(join(sitePath, 'server.json')), patience);
      expect(readServer().args).toEqual(['dev', '--host', 'localhost', '--ignore-lock']);
      const guide = join(sitePath, 'src/content/docs/guide.md');
      const home = join(sitePath, 'src/content/docs/index.mdx');
      writeFileSync(guide, 'my guide\n');
      writeFileSync(home, 'my home\n');

      edit('stainlex.yml', (text) =>
        replaceOnce(text, '      create: post /accounts', '      open: post /accounts'),
      );
      await vi.waitUntil(
        () => readFileSync(join(sitePath, 'src/stainlex/sdk.json'), 'utf8').includes('"open"'),
        patience,
      );

      expect(readFileSync(guide, 'utf8')).toBe('my guide\n');
      expect(readFileSync(home, 'utf8')).toBe('my home\n');
      const { pids } = readServer();
      expect(pids.map(isRunning)).toEqual([true, true]);
      hostProcess.emit(signal);
      expect(await running).toBe(expectedCode);
      await vi.waitUntil(() => !pids.some(isRunning), patience);
      expect(reporter.stdout).toContain('ready on http://localhost:4321/');
      expect(reporter.stdout).toContain('The docs target is a preview');
      expect(hostProcess.listenerCount('SIGHUP')).toBe(0);
    },
    300_000,
  );

  it('exits 2 with the line to add when targets.docs is absent', async () => {
    edit('stainlex.yml', (text) => replaceOnce(text, '  docs: {}\n', ''));

    expect(await runDocs()).toBe(ExitCode.usage);
    expect(reporter.stderr).toContain('have this line:\n  docs: {}');
    expect(reporter.stderr).toContain('{"targets":{"docs":{"output_path":"../docs"}}}');
    expect(existsSync(sitePath)).toBe(false);
  }, 120_000);

  it('writes the site and says how to install it when it is not installed', async () => {
    expect(await runDocs()).toBe(ExitCode.failed);
    expect(reporter.stderr).toContain('its packages are not installed');
    expect(existsSync(join(sitePath, 'src/stainlex/sdk.json'))).toBe(true);
    expect(existsSync(join(sitePath, 'node_modules'))).toBe(false);
  }, 120_000);

  it('refuses --format json, which cannot hold a run without an end', async () => {
    expect(await runDocs(['--format', 'json'])).toBe(ExitCode.usage);
    expect(reporter.stderr).toContain('use --format pretty');
  });
});
