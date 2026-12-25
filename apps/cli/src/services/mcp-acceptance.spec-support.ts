import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, sep } from 'node:path';
import { platform } from 'node:process';
import { pathToFileURL } from 'node:url';

import { vi } from 'vitest';

import type { IEgressSentinel } from '../../../../test/support/interfaces/i-egress-sentinel.js';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import type { IGitProgramLog } from '../interfaces/i-git-program-log.js';
import { prepareMcpWorkspace, runGit } from './mcp-workspace.spec-support.js';

/** The host Go would fetch modules from; nothing resolves it, so only the recording proxy ever sees it. */
export const goProxyHost = 'goproxy.invalid';

/** The host a partial clone's `origin` names; nothing resolves it either. */
export const gitRemoteHost = 'git.invalid';

/** The fixture's own target line, which the three targets replace. */
const fixtureTarget = '  typescript: { package_name: acme }';

/** One target of each language, so every toolchain a build or a diff can start is started. */
const everyTarget = [
  fixtureTarget,
  '  python: { package_name: acme }',
  '  go: { package_name: acme, options: { go_module_path_override: example.invalid/acme } }',
].join('\n');

/**
 * Prepares the MCP workspace with a TypeScript, a Python and a Go target, each with an output path, committed after the
 * release tag (M11 task 853).
 *
 * @param root - an empty scratch directory.
 * @returns the workspace's directory.
 */
export function prepareEveryTargetWorkspace(root: string): string {
  const { directory } = prepareMcpWorkspace(root);
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(
    configPath,
    replaceOnce(readFileSync(configPath, 'utf8'), fixtureTarget, everyTarget),
  );
  const targets = Object.fromEntries(
    ['typescript', 'python', 'go'].map((name) => [name, { output_path: `../../sdks/${name}` }]),
  );
  mkdirSync(join(directory, '.stainlex'), { recursive: true });
  writeFileSync(join(directory, '.stainlex', 'workspace.json'), JSON.stringify({ targets }));
  rmSync(join(directory, '.stainless'), { recursive: true });
  runGit(directory, ['add', '-A']);
  runGit(directory, ['commit', '-m', 'feat: add the python and go targets']);
  return directory;
}

/**
 * Makes a blobless clone of a repository whose missing blobs git would fetch from {@link gitRemoteHost} through the
 * recording proxy (M11 task 853).
 *
 * @param source - the repository to clone.
 * @param directory - where the clone is made.
 * @param sentinel - the started sentinel.
 * @returns a blob of the first commit that the clone lacks.
 * @remarks
 * The proxy is set in the clone's own config, because stainlex runs git with an environment that carries no proxy
 * variable. The files of `main` are checked out before `origin` moves, so only a read of history needs a fetch.
 */
export function preparePartialClone(
  source: string,
  directory: string,
  sentinel: IEgressSentinel,
): string {
  runGit(source, ['config', 'uploadpack.allowFilter', 'true']);
  runGit(source, ['clone', '--quiet', '--filter=blob:none', pathToFileURL(source).href, directory]);
  runGit(directory, ['remote', 'set-url', 'origin', `http://${gitRemoteHost}/acme/sdk.git`]);
  runGit(directory, ['config', 'http.proxy', sentinel.proxyUrl]);
  const missing = readGit(directory, ['rev-list', '--objects', '--all', '--missing=print'])
    .split('\n')
    .find((line) => line.startsWith('?'));
  if (missing === undefined) {
    throw new Error('the partial clone lacks no blob, so it proves nothing');
  }
  return missing.slice(1);
}

/**
 * Sends every tool a build or a diff starts to the sentinel for the current spec: the proxy variables, an empty Go
 * module cache and a Go module proxy nothing resolves. `vi.unstubAllEnvs` undoes it.
 *
 * @param sentinel - the started sentinel.
 * @param moduleCache - a directory that does not exist yet, which Go fills only by downloading.
 */
export function routeToolsThroughSentinel(sentinel: IEgressSentinel, moduleCache: string): void {
  const names = new Set<string>();
  for (const [name, value] of Object.entries(sentinel.environment)) {
    // Windows keeps one variable per name whatever its case, so each is stubbed once.
    const key = platform === 'win32' ? name.toUpperCase() : name;
    if (!names.has(key)) {
      names.add(key);
      vi.stubEnv(name, value);
    }
  }
  vi.stubEnv('GOMODCACHE', moduleCache);
  vi.stubEnv('GOFLAGS', '-modcacherw');
  vi.stubEnv('GOPROXY', `https://${goProxyHost}`);
  vi.stubEnv('GOSUMDB', 'off');
  vi.stubEnv('GOPRIVATE', '');
}

/**
 * Reads a blob the partial clone lacks, as git itself does, so its lazy fetch must reach the sentinel: git's positive
 * control.
 *
 * @param directory - the partial clone.
 * @param blob - a blob it lacks, from {@link preparePartialClone}.
 */
export function runGitEgressControl(directory: string, blob: string): Promise<void> {
  return runToEnd('git', ['cat-file', '-p', blob], directory);
}

/**
 * Checks out another version of the filtered file, as git itself does, so every program of
 * {@link installGitPrograms} must start: their positive control.
 *
 * @param directory - the repository.
 */
export async function runGitProgramControl(directory: string): Promise<void> {
  await runToEnd('git', ['checkout', 'HEAD~1', '--', 'model.bin'], directory);
  await runToEnd('git', ['checkout', 'HEAD', '--', 'model.bin'], directory);
  writeFileSync(join(directory, 'model.bin'), 'three\n');
  await runToEnd('git', ['add', 'model.bin'], directory);
  await runToEnd('git', ['reset', '--hard', 'HEAD'], directory);
}

/**
 * Asks Go for a module that no cache holds, so its download must reach the sentinel: Go's positive control.
 *
 * @param directory - an empty directory, which becomes a module.
 */
export function runGoEgressControl(directory: string): Promise<void> {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'go.mod'), 'module example.invalid/control\n\ngo 1.21\n');
  return runToEnd('go', ['mod', 'download', 'example.invalid/missing@v1.0.0'], directory);
}

/**
 * Makes a repository start a program from each place git can be told to: an LFS filter, a `post-index-change` hook and a
 * `core.fsmonitor` program (M11 task 853). Any of them could reach the network where no proxy sees it, so each writes
 * its name to a log when it starts, and an offline run must leave the log empty.
 *
 * @param directory - the repository; it gains a commit with a file the filter handles, changed in a second commit.
 * @returns reads the names of the programs started since the last {@link IGitProgramLog.clear}.
 */
export function installGitPrograms(directory: string): IGitProgramLog {
  commitFilteredFile(directory);
  const besideRepository = join(directory, '..', basename(directory));
  const log = `${besideRepository}-programs.log`;
  const record = (name: string): string => `echo ${name} >> "${log.split(sep).join('/')}"`;
  const hooks = join(directory, '.git', 'hooks');
  const monitor = `${besideRepository}-fsmonitor.sh`;
  mkdirSync(hooks, { recursive: true });
  const executable = { mode: 0o755 };
  writeFileSync(join(hooks, 'post-index-change'), `#!/bin/sh\n${record('hook')}\n`, executable);
  writeFileSync(monitor, `#!/bin/sh\n${record('fsmonitor')}\nexit 1\n`, executable);
  for (const [name, value] of [
    ['filter.recorded.clean', `${record('clean')}; cat`],
    ['filter.recorded.smudge', `${record('smudge')}; cat`],
    ['filter.recorded.required', 'true'],
    ['core.fsmonitor', monitor.split(sep).join('/')],
  ] as const) {
    runGit(directory, ['config', name, value]);
  }
  const clear = (): void => rmSync(log, { force: true });
  clear();
  return {
    read: () =>
      existsSync(log) ? [...new Set(readFileSync(log, 'utf8').trim().split(/\s+/u))].sort() : [],
    clear,
  };
}

/**
 * Commits a file that a filter handles as LFS does, then a change of it, before the filter is configured. The filter has a
 * name of its own, because a machine with git-lfs sets `filter.lfs.process` for every repository, which git would run
 * instead of the recorded commands.
 */
function commitFilteredFile(directory: string): void {
  writeFileSync(join(directory, '.gitattributes'), '*.bin filter=recorded\n');
  for (const text of ['one\n', 'two\n']) {
    writeFileSync(join(directory, 'model.bin'), text);
    runGit(directory, ['add', '-A']);
    runGit(directory, ['commit', '-m', 'chore: change the model']);
  }
}

/** Runs git and returns what it printed. */
export function readGit(directory: string, args: readonly string[]): string {
  const result = spawnSync('git', [...args], { cwd: directory, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  }
  return result.stdout;
}

/**
 * Runs a tool to its end, whatever its exit code: a control's request is refused, so it always fails. It never blocks
 * this process, whose event loop runs the recording proxy.
 */
async function runToEnd(
  command: string,
  args: readonly string[],
  directory: string,
): Promise<void> {
  const child = spawn(command, [...args], { cwd: directory, stdio: 'ignore' });
  await once(child, 'close');
}

/**
 * Runs printed commands in the shell they were printed for: PowerShell on Windows, a POSIX shell elsewhere.
 *
 * @param directory - where they run.
 * @param commands - the commands, in order.
 */
export function runShellCommands(directory: string, commands: readonly string[]): void {
  const script = commands.join('\n');
  const [shell, flags] =
    platform === 'win32' ? ['powershell', ['-NoProfile', '-Command']] : ['sh', ['-ec']];
  const result = spawnSync(shell, [...flags, script], { cwd: directory, encoding: 'utf8' });
  if (commands.length === 0 || result.status !== 0) {
    throw new Error(`the ${String(commands.length)} commands failed: ${result.stderr}`);
  }
}
