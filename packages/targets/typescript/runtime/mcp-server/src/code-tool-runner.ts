import { spawn, spawnSync, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { sandboxLimits } from './code-limits';
import { logVariable, openVariables, sdkPackageName } from './code-settings';
import { readProcessLine, type CodeRequest, type CodeResult } from './code-tool-types';
import { pickSystemVariables } from './deno-path';
import { watchMemory, type StopWatch } from './memory-watch';

/** Starts a process, as Node's `spawn` does. */
export type SpawnProcess = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

/** One run of submitted code. */
export interface CodeRun {
  /** The Deno program. */
  denoPath: string;
  request: CodeRequest;
  /** The port of the gate, the one address the sandbox may reach. */
  gatePort: number;
  /** Aborted when nobody waits for the result any more. */
  signal: AbortSignal;
}

/** The program Deno runs, which `tsc` writes beside this file. */
const workerPath = join(__dirname, 'code-worker.cjs');

/** The most the sandbox may write: three texts at the limit of a result, each character written as an escape. */
const outputLimit = sandboxLimits.resultCharacters * 3 * 6 + 10_000;

/** How V8 says that the heap is full, in what it writes and in how the process ends. */
const heapMessagePattern = /out of memory|heap limit/i;

/** How long the end of a process may come after the end of its memory readings. */
const endMilliseconds = 2000;

/**
 * Runs submitted code in a Deno process of its own, and stops that process when it is done, takes too long, takes too
 * much memory, writes too much or is no longer waited for.
 *
 * @param start starts the process. A test can give its own.
 * @returns what the code gave. A run that failed gives a result too, whose errors say what to change.
 */
export async function runSandbox(run: CodeRun, start: SpawnProcess = spawn): Promise<CodeResult> {
  const readable = listReadablePaths();
  if (readable.some((path) => path.includes(','))) {
    // Deno takes a comma as the end of a path, so the flag would open another folder than the one that is meant.
    return toFailure(
      'This server is installed in a folder whose path has a comma in it, in which it cannot run code. Ask whoever runs the server to move it to another folder.',
    );
  }
  if (run.signal.aborted) {
    return toFailure('The call was cancelled.');
  }
  const child = start(run.denoPath, listArguments(readable, run.gatePort), {
    cwd: dirname(__dirname),
    env: buildEnvironment(process.env),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    // Its own process group, which is what makes the whole tree killable there.
    detached: process.platform !== 'win32',
  });
  return watch(child, run);
}

/**
 * Lists what the sandbox may read: this package's own code, the package folders it and the SDK load from, and the SDK.
 * The rest of the SDK's folder stays closed, because in a checkout it can hold an `.env` file.
 */
function listReadablePaths(): string[] {
  const packageDirectory = dirname(__dirname);
  const sdkRoot = findPackageRoot(require.resolve(sdkPackageName));
  const paths = [
    __dirname,
    join(packageDirectory, 'package.json'),
    ...[sdkPackageName, 'typescript'].flatMap((name) => findModuleFolder(name) ?? []),
    findPackageRoot(require.resolve('typescript')),
    ...['package.json', 'dist', 'node_modules'].map((name) => join(sdkRoot, name)),
    ...findEnclosingModuleFolder(sdkRoot),
  ];
  // Both the path as it is written and where its links lead, because Deno asks for each. `native` also writes a short
  // Windows name (`RUNNER~1`) in full, as Deno does.
  return [
    ...new Set(paths.filter((path) => existsSync(path)).flatMap((path) => [path, realpathSync.native(path)])),
  ];
}

/** Finds the `node_modules` this file loads a package from. */
function findModuleFolder(name: string): string | undefined {
  return require.resolve.paths(name)?.find((folder) => existsSync(join(folder, name)));
}

/** Finds the `node_modules` a package lies in, where a package manager puts what it needs beside it. */
function findEnclosingModuleFolder(packageRoot: string): string[] {
  // Two levels, as the name of a package may have a scope.
  return [dirname(packageRoot), dirname(dirname(packageRoot))].filter(
    (folder) => basename(folder) === 'node_modules',
  );
}

/** Finds the folder of the package a file is in. */
function findPackageRoot(path: string): string {
  let folder = dirname(path);
  while (!existsSync(join(folder, 'package.json')) && dirname(folder) !== folder) {
    folder = dirname(folder);
  }
  return folder;
}

/**
 * Lists the arguments of Deno. Whatever no flag allows is refused without a question: files, other programs, the system
 * and every network address but the gate's.
 */
function listArguments(readable: readonly string[], gatePort: number): string[] {
  return [
    'run',
    '--quiet',
    '--no-prompt',
    '--no-config',
    // Without these, code could import from a few public hosts, and so send them what it knows.
    '--no-remote',
    '--deny-import',
    '--node-modules-dir=manual',
    `--allow-read=${readable.join(',')}`,
    `--allow-net=127.0.0.1:${gatePort}`,
    `--allow-env=${[...openVariables, logVariable].join(',')}`,
    `--v8-flags=--max-old-space-size=${sandboxLimits.heapMegabytes}`,
    workerPath,
  ];
}

/** Builds the sandbox's environment from nothing, so that a variable nobody thought of is never in it. */
function buildEnvironment(environment: NodeJS.ProcessEnv): Record<string, string> {
  const open = openVariables.flatMap((name) => {
    const value = environment[name];
    return value === undefined ? [] : [[name, value]];
  });
  return {
    ...pickSystemVariables(environment),
    ...(Object.fromEntries(open) as Record<string, string>),
    // A file where Deno looks for a folder. It then keeps its caches in memory, and code finds no `localStorage` or
    // `caches` to leave something in for a later call.
    DENO_DIR: workerPath,
    DENO_NO_UPDATE_CHECK: '1',
    NO_COLOR: '1',
  };
}

/** The runs whose process has not ended yet. */
const runningSandboxes = new Set<ChildProcess>();

/** Ends every sandbox with this process, which `exit` tells of but a signal does not. */
function stopWithServer(): void {
  process.once('exit', () => {
    runningSandboxes.forEach(killTree);
  });
  // Over HTTP the server listens for them itself, and lets running calls end first.
  const signals = (['SIGINT', 'SIGTERM', 'SIGHUP'] as const).filter(
    (signal) => process.listenerCount(signal) === 0,
  );
  for (const signal of signals) {
    process.once(signal, () => {
      runningSandboxes.forEach(killTree);
      // The listener is gone now, so this ends the process as the signal would have.
      process.kill(process.pid, signal);
    });
  }
}

let isStoppedWithServer = false;

/** Hands the process its request once its memory is watched, and waits for its result or for a reason to stop it. */
function watch(child: ChildProcess, { request, signal }: CodeRun): Promise<CodeResult> {
  if (!isStoppedWithServer) {
    isStoppedWithServer = true;
    stopWithServer();
  }
  runningSandboxes.add(child);
  return new Promise((resolve) => {
    let stopReason: string | undefined;
    const stop = (reason: string): void => {
      stopReason ??= reason;
      killTree(child);
    };
    const onAbort = (): void => {
      stop('The call was cancelled.');
    };
    const timer = setTimeout(() => {
      stop(
        `The code ran longer than ${sandboxLimits.runMilliseconds / 1000} seconds and was stopped. Do less in one call: fetch fewer pages, or split the work over several calls.`,
      );
    }, sandboxLimits.runMilliseconds);
    let stopWatch: StopWatch | undefined;
    let endTimer: NodeJS.Timeout | undefined;
    let isRequestSent = false;
    const startWatch = (pid: number): StopWatch =>
      watchMemory(pid, {
        onReading: (megabytes) => {
          if (megabytes > sandboxLimits.processMegabytes) {
            stop(describeFullMemory());
          } else if (!isRequestSent) {
            isRequestSent = true;
            child.stdin?.end(JSON.stringify(request));
          }
        },
        onEnd: () => {
          // Most often the process has ended, and this is told first.
          endTimer = setTimeout(() => {
            stop(
              'This server cannot read how much memory the code takes, so the code was stopped. Ask whoever runs the server to check that it may start PowerShell on Windows, or ps on macOS.',
            );
          }, endMilliseconds);
        },
      });
    const finish = (result: CodeResult): void => {
      clearTimeout(timer);
      clearTimeout(endTimer);
      stopWatch?.();
      signal.removeEventListener('abort', onAbort);
      runningSandboxes.delete(child);
      resolve(result);
    };
    signal.addEventListener('abort', onAbort, { once: true });

    const output = { stdout: '', stderr: '' };
    for (const name of ['stdout', 'stderr'] as const) {
      child[name]?.setEncoding('utf8').on('data', (text: string) => {
        output[name] += text;
        // Only until the code is sent, as it can write such a line too.
        const pid = stopWatch === undefined ? readProcessLine(output.stdout) : undefined;
        if (pid !== undefined) {
          stopWatch = startWatch(pid);
        }
        if (output[name].length > outputLimit) {
          output[name] = output[name].slice(0, outputLimit);
          stop('The code wrote too much and was stopped. Return the result from run instead of printing it.');
        }
      });
    }
    child.once('error', (error: NodeJS.ErrnoException) => {
      finish(
        toFailure(
          `Deno did not start (${error.code ?? 'unknown error'}). Check the Deno that DENO_PATH or PATH names.`,
        ),
      );
    });
    child.once('close', (exitCode, exitSignal) => {
      const result = stopReason === undefined ? readResult(output.stdout) : toFailure(stopReason);
      finish(result ?? toFailure(describeExit(output.stderr, exitSignal ?? exitCode)));
    });
    // A process that ends before it has read everything closes the pipe. How it ended says more than that.
    child.stdin?.on('error', () => undefined);
  });
}

/** Kills a process and everything it started. */
function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  if (process.platform === 'win32') {
    const taskkill = join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    spawnSync(taskkill, ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // The group has already gone.
    }
  }
  child.kill('SIGKILL');
}

/** Reads the last line the sandbox wrote. The code can write there too, so only what has the right shape counts. */
function readResult(output: string): CodeResult | undefined {
  try {
    const { isError, value, log, errors } = JSON.parse(output.trimEnd().split('\n').at(-1) ?? '') as Partial<
      Record<keyof CodeResult, unknown>
    >;
    return typeof value === 'string' && typeof log === 'string' && typeof errors === 'string' ?
        { isError: isError !== false, value, log, errors }
      : undefined;
  } catch {
    return undefined;
  }
}

/** Says why there is no result, from how the process ended. */
function describeExit(errors: string, exit: number | NodeJS.Signals | null): string {
  if (heapMessagePattern.test(errors)) {
    return describeFullMemory();
  }
  const detail = errors.trim() === '' ? '' : `\n\n${errors.trim()}`;
  return `The code ended without a result (exit ${exit ?? 'unknown'}). Return the result from run, and do not end the process yourself.${detail}`;
}

/** Says that the code took too much memory: for its objects, which Deno limits, or in all, which the server does. */
function describeFullMemory(): string {
  const { heapMegabytes, processMegabytes } = sandboxLimits;
  return `The code needed more than ${heapMegabytes} MB of memory for its objects, or ${processMegabytes} MB in all, and was stopped. Keep only the fields you need, and work through long lists page by page.`;
}

/** Makes the result of a run that failed before it had one. */
function toFailure(errors: string): CodeResult {
  return { isError: true, value: '', log: '', errors };
}
