#!/usr/bin/env node
// Measures what a CLI bundle costs: the wall time, private memory and peak private memory of common commands, the
// median of several runs each. It judges nothing and no check runs it: the numbers vary between machines.
//
// Each command runs twice per round: once plain, for its time, and once with this file preloaded, which reads the
// process's own memory from the operating system as it exits (`monitor daemon`: after ten idle seconds, then exits).
//
// Usage: node tools/measure-cli-memory.mjs <stainlex.mjs> [runs]   (default: 5 runs)

import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** Names the file the preloaded copy of this script writes its reading to. */
const readingFileVariable = 'STAINLEX_MEMORY_READING_FILE';
/** Set for a command that runs until stopped: how long it idles before it is read and ended. */
const idleMsVariable = 'STAINLEX_MEMORY_IDLE_MS';

/** This process's private and peak private memory in MB (Linux keeps a peak of resident memory only). */
function readOwnMemory() {
  if (process.platform === 'win32') {
    const script = `$p = Get-Process -Id ${process.pid}; "$($p.PrivateMemorySize64) $($p.PeakPagedMemorySize64)"`;
    const output = execFileSync('powershell', ['-NoProfile', '-Command', script], {
      encoding: 'utf8',
    });
    return output
      .trim()
      .split(' ')
      .map((bytes) => Number(bytes) / 1024 ** 2);
  }
  const readKb = (file, field) =>
    [
      ...readFileSync(`/proc/self/${file}`, 'utf8').matchAll(
        new RegExp(String.raw`^${field}:\s+(\d+)`, 'gm'),
      ),
    ].reduce((total, [, kb]) => total + Number(kb), 0) / 1024;
  return [readKb('smaps_rollup', String.raw`Private_\w+`), readKb('status', 'VmHWM')];
}

/** Runs the bundle once and returns its wall time in milliseconds. */
async function runOnce(args, cwd, environment, nodeArgs = []) {
  const startedAt = performance.now();
  const child = spawn(process.execPath, [...nodeArgs, ...args], {
    cwd,
    env: { ...process.env, ...environment },
    stdio: 'ignore',
  });
  const [exitCode] = await once(child, 'exit');
  if (exitCode !== 0) {
    throw new Error(`${args.slice(1).join(' ')} exited ${String(exitCode)}.`);
  }
  return performance.now() - startedAt;
}

const median = (values) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];

/** Writes a project with a small spec and one monitor check of `origin`. */
function writeProject(directory, origin) {
  const fixture = new URL('../packages/conformance/fixtures/basic/', import.meta.url);
  for (const name of ['openapi.yml', 'stainless.yml']) {
    copyFileSync(new URL(name, fixture), join(directory, name));
  }
  mkdirSync(join(directory, '.stainless'));
  writeFileSync(
    join(directory, '.stainless', 'workspace.json'),
    JSON.stringify({
      openapi_spec: '../openapi.yml',
      stainless_config: '../stainless.yml',
      targets: { typescript: { output_path: '../sdk' } },
    }),
  );
  mkdirSync(join(directory, 'monitors'));
  writeFileSync(
    join(directory, 'monitors', 'health.monitor.yml'),
    JSON.stringify({
      name: 'health',
      schedule: { every: '1h' },
      steps: [{ request: { method: 'GET', url: `${origin}/` } }],
    }),
  );
}

/** Measures every command `runs` times and prints one table row each. */
async function measure(bundle, runs) {
  const server = createServer((_request, response) => response.end('{}')).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-memory-'));
  const readingFile = join(directory, 'reading.json');
  writeProject(directory, `http://127.0.0.1:${server.address().port}`);
  const commands = [
    ['--version'],
    ['--help'],
    ['lint', '--config', 'stainless.yml', '--fail-on', 'never'],
    ['build', '--config', 'stainless.yml', '--skip-tests', '--fail-on', 'never'],
    ['monitor', 'run'],
    ['monitor', 'daemon'],
  ];
  console.log('| Command | Time (ms) | Private (MB) | Peak (MB) |\n|---|---|---|---|');
  try {
    for (const command of commands) {
      const idle = command[1] === 'daemon' ? { [idleMsVariable]: '10000' } : {};
      const times = [];
      const readings = [];
      for (let run = 0; run < runs; run += 1) {
        if (command[1] !== 'daemon') {
          times.push(await runOnce([bundle, ...command], directory, {}));
        }
        const environment = { [readingFileVariable]: readingFile, ...idle };
        await runOnce([bundle, ...command], directory, environment, ['--import', import.meta.url]);
        readings.push(JSON.parse(readFileSync(readingFile, 'utf8')));
      }
      const time = times.length === 0 ? '-' : median(times).toFixed(0);
      const [memory, peak] = [0, 1].map((index) =>
        median(readings.map((r) => r[index])).toFixed(0),
      );
      console.log(`| \`${command.join(' ')}\` | ${time} | ${memory} | ${peak} |`);
    }
  } finally {
    server.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

const readingFile = process.env[readingFileVariable];
if (readingFile !== undefined) {
  delete process.env[readingFileVariable];
  process.on('exit', () => writeFileSync(readingFile, JSON.stringify(readOwnMemory())));
  const idleMs = process.env[idleMsVariable];
  if (idleMs !== undefined) {
    setTimeout(() => process.exit(0), Number(idleMs));
  }
} else if (import.meta.main) {
  await measure(resolve(process.argv[2]), Number(process.argv[3] ?? 5));
}
