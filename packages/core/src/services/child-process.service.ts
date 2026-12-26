import { AsyncLocalStorage } from 'node:async_hooks';
import { type ChildProcessByStdio, spawn, spawnSync } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

import type { ILaunchedProcess, ILaunchRequest, IProcessLauncher } from '@stainlex/mock-server';
import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
} from '@stainlex/writer-kit';

import { childProcessStoppingRefusal } from '../constants/child-process-stopping-refusal.constant.js';
import { offlineToolEnvironment } from '../constants/offline-tool-environment.constant.js';
import type { IActiveChildProcess } from '../interfaces/i-active-child-process.js';
import type { EnvService } from './env.service.js';

/** Windows has no process groups to signal, so its process tree is killed with `taskkill /T`. */
const isWindows = process.platform === 'win32';

/** A UTF-16 low surrogate: a tail that starts with one has cut a character in half. */
const leadingLowSurrogatePattern = /^[\uDC00-\uDFFF]/;

/**
 * Runs child processes to completion, never past a time limit, and launches long-running ones (the
 * mock server); it never leaves one behind.
 *
 * @remarks
 * - The executable is spawned directly, never through a shell, so arguments are passed as given
 *   on every platform and paths may contain spaces.
 * - Output is decoded as UTF-8 by the stream itself, so a character split across chunks is never
 *   mangled, and only a bounded tail of it is kept, so a chatty child cannot grow memory.
 * - It is the one spawn path: {@link run} for a command that runs to completion, {@link launch}
 *   (`IProcessLauncher`) for one that runs until it is stopped. Both are tracked until they exit, so
 *   {@link stopAll} and {@link killAllNow} reach them all (G47-I6).
 * - A timeout, a launched process's `stop()`, and {@link stopAll}, kill the whole process tree, not just the child: a test runner
 *   such as Jest starts workers, and killing only the parent would orphan them.
 *   - POSIX: the child leads its own process group. It is sent `SIGTERM` first, so it can stop its
 *     own work, and after a grace period everything left in its group is sent `SIGKILL`.
 *   - Windows: `taskkill /T /F` walks the tree; there is no polite signal to send first.
 * - Because a POSIX child leads its own group, a terminal's Ctrl+C does not reach it. Whoever owns
 *   the process (the CLI) must call {@link stopAll} when it is interrupted, and {@link killAllNow}
 *   when it is interrupted again and about to exit, so no child outlives stainlex.
 * - A run that promises no network is wrapped in {@link runOffline}. Being the one spawn path, it is the one place
 *   the promise can be kept for every caller, those written later included.
 */
export class ChildProcessService implements IProcessLauncher, IProcessRunner {
  private readonly activeChildren = new Set<IActiveChildProcess>();

  private readonly offlineScope = new AsyncLocalStorage<boolean>();

  private isStopping = false;

  /**
   * @param envService - builds each child's environment.
   * @param killGraceMs - how long a child has to stop after `SIGTERM` before its group is killed.
   */
  constructor(
    private readonly envService: EnvService,
    private readonly killGraceMs: number,
  ) {}

  /** Whether the caller is inside {@link runOffline}. */
  get isOffline(): boolean {
    return this.offlineScope.getStore() === true;
  }

  /**
   * Runs work whose every child process, however deep the call that starts it, gets
   * {@link offlineToolEnvironment}.
   *
   * @param work - the work, such as one `build --offline`.
   * @returns what the work returns.
   * @remarks
   * The scope follows the work's own asynchronous calls, so an online run beside it on the same service is not
   * affected.
   */
  runOffline<T>(work: () => Promise<T>): Promise<T> {
    return this.offlineScope.run(true, work);
  }

  /**
   * Runs one child process.
   *
   * @param request - the executable, its arguments, directory, environment, time limit and output
   *   cap.
   * @returns how it ended and the tail of what it printed. It never rejects: a child that cannot
   *   start, or is refused because {@link stopAll} was called, resolves with `spawnError` set.
   */
  async run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    const outcome: IChildProcessOutcome = {
      exitCode: null,
      signal: null,
      timedOut: false,
      spawnError: null,
      stdout: '',
      stderr: '',
      output: '',
      outputHead: '',
      outputChars: 0,
      isOutputCut: false,
    };
    if (this.isStopping) {
      return { ...outcome, spawnError: childProcessStoppingRefusal };
    }
    const child = this.trySpawnChild(request, this.resolveRunEnvironment(request), request.stdin);
    if (typeof child === 'string') {
      return { ...outcome, spawnError: child };
    }
    this.captureOutputTails(child, outcome, request.outputLimitChars);
    const ended = new Promise<IChildProcessOutcome>((resolve) => {
      child.once('error', (error: Error) => resolve({ ...outcome, spawnError: error.message }));
      child.once('close', (exitCode, signal) => resolve({ ...outcome, exitCode, signal }));
    });
    const activeChild: IActiveChildProcess = { child, closed: ended.then(() => undefined) };
    this.activeChildren.add(activeChild);
    const timer = setTimeout(() => {
      outcome.timedOut = true;
      void this.killTree(activeChild);
    }, request.timeoutMs);
    try {
      return await ended;
    } finally {
      clearTimeout(timer);
      this.activeChildren.delete(activeChild);
    }
  }

  /**
   * Starts a long-running process, such as Prism, and tracks it until it exits.
   *
   * @param request - the executable, its arguments, directory and environment.
   * @returns the running process, at once. Its output is drained from the first byte, whether or
   *   not anyone listens, so a full pipe can never block it. It never throws: a process that cannot
   *   start sends the error's message to its output and exits; one whose spawn Node throws on
   *   ({@link trySpawnChild}), or refused because {@link stopAll} was called, is returned already
   *   exited, and hands the reason to each listener.
   * @remarks
   * Its `stop()` is the same tree kill as a timeout: `SIGTERM`, then `SIGKILL` to its process group
   * after the grace period (POSIX), or `taskkill /T /F` (Windows).
   */
  launch(request: ILaunchRequest): ILaunchedProcess {
    if (this.isStopping) {
      return this.toExitedLaunch(childProcessStoppingRefusal);
    }
    const child = this.trySpawnChild(
      request,
      this.envService.resolveChildEnvironment(this.withOfflineVariables(request.environment)),
    );
    if (typeof child === 'string') {
      return this.toExitedLaunch(child);
    }
    const listeners: Array<(chunk: string) => void> = [];
    const forward = (chunk: string): void => {
      listeners.forEach((listener) => {
        listener(chunk);
      });
    };
    child.stdout.setEncoding('utf8').on('data', forward);
    child.stderr.setEncoding('utf8').on('data', forward);
    let hasExited = false;
    const closed = new Promise<void>((resolve) => {
      child.once('error', (error: Error) => {
        forward(error.message);
        resolve();
      });
      child.once('close', () => resolve());
    }).then(() => {
      hasExited = true;
      this.activeChildren.delete(activeChild);
    });
    const activeChild: IActiveChildProcess = { child, closed };
    this.activeChildren.add(activeChild);
    return {
      onOutput: (listener): void => {
        listeners.push(listener);
      },
      exited: closed,
      hasExited: () => hasExited,
      stop: () => (hasExited ? Promise.resolve() : this.killTree(activeChild)),
    };
  }

  /**
   * Builds a run's environment: isolated or inherited, as its request says.
   *
   * @param request - the run.
   * @returns the child's whole environment.
   */
  private resolveRunEnvironment(request: IChildProcessRequest): NodeJS.ProcessEnv {
    const { envService } = this;
    const environment = this.withOfflineVariables(request.environment);
    return request.isEnvironmentIsolated
      ? envService.resolveIsolatedEnvironment(environment)
      : envService.resolveChildEnvironment(environment);
  }

  /**
   * Adds {@link offlineToolEnvironment} to a child's variables in an offline run. It goes on last, so no caller's
   * own variable puts the network back.
   */
  private withOfflineVariables(
    environment: Readonly<Record<string, string>>,
  ): Readonly<Record<string, string>> {
    return this.isOffline ? { ...environment, ...offlineToolEnvironment } : environment;
  }

  /**
   * A launch that never started: already exited, handing its reason to each listener.
   *
   * @param reason - why it did not start.
   * @returns the exited process.
   */
  private toExitedLaunch(reason: string): ILaunchedProcess {
    return {
      onOutput: (listener): void => {
        listener(reason);
      },
      exited: Promise.resolve(),
      hasExited: () => true,
      stop: () => Promise.resolve(),
    };
  }

  /**
   * {@link spawnChild}, with a spawn that Node refuses by throwing turned into the error's message.
   *
   * @returns the child, or why it could not start.
   * @remarks
   * Node emits only `EACCES`, `EAGAIN`, `EMFILE`, `ENFILE` and `ENOENT` as an `error` event, and
   * throws every other spawn failure from `spawn` itself. Windows reports a `CreateProcess` it
   * refuses, which a loaded machine does, as `EPERM`, so without this `run` rejected and `launch`
   * threw, against their contracts (M4 task 327).
   */
  private trySpawnChild(
    request: ILaunchRequest,
    environment: NodeJS.ProcessEnv,
    stdin?: string,
  ): ChildProcessByStdio<Writable | null, Readable, Readable> | string {
    try {
      return this.spawnChild(request, environment, stdin);
    } catch (error) {
      return error instanceof Error ? error.message : 'the process could not be started';
    }
  }

  /**
   * Spawns the executable directly, never through a shell, with piped output, the environment
   * {@link EnvService} built for it, and (POSIX) as the leader of its own process group, so its
   * tree can be killed.
   *
   * @param request - the executable, its arguments and its directory.
   * @param environment - the child's whole environment: inherited for a launch, inherited or
   *   isolated for a run, as its request says.
   * @param stdin - the text written to the child's standard input, which is then closed. Absent: the
   *   child's standard input is ignored (the null device), as it always was.
   */
  private spawnChild(
    request: ILaunchRequest,
    environment: NodeJS.ProcessEnv,
    stdin?: string,
  ): ChildProcessByStdio<Writable | null, Readable, Readable> {
    const options = { cwd: request.cwd, env: environment, windowsHide: true, detached: !isWindows };
    const child =
      stdin === undefined
        ? spawn(request.command, [...request.args], {
            ...options,
            stdio: ['ignore', 'pipe', 'pipe'],
          })
        : spawn(request.command, [...request.args], {
            ...options,
            stdio: ['pipe', 'pipe', 'pipe'],
          });
    // A child that exits before reading all of its input is not a failure of this write.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(stdin);
    return child;
  }

  /**
   * Keeps the tail of each stream, and the head and tail of their combination, in `outcome` as the
   * child writes, decoding UTF-8 in the stream so
   * a character split across chunks arrives whole.
   */
  private captureOutputTails(
    child: ChildProcessByStdio<Writable | null, Readable, Readable>,
    outcome: IChildProcessOutcome,
    limitChars: number,
  ): void {
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      outcome.stdout = this.keepTail(outcome.stdout + chunk, limitChars);
      this.appendOutput(outcome, chunk, limitChars);
    });
    child.stderr.on('data', (chunk: string) => {
      outcome.stderr = this.keepTail(outcome.stderr + chunk, limitChars);
      this.appendOutput(outcome, chunk, limitChars);
    });
  }

  /**
   * Adds a chunk to the combined output's head and tail, counts it, and records whether anything
   * was dropped.
   *
   * @param outcome - the outcome being filled.
   * @param chunk - what the child just wrote, decoded.
   * @param limitChars - how much of the combined output is kept.
   */
  private appendOutput(outcome: IChildProcessOutcome, chunk: string, limitChars: number): void {
    const combined = outcome.output + chunk;
    outcome.outputHead = (outcome.outputHead + chunk).slice(0, limitChars);
    outcome.outputChars += chunk.length;
    outcome.output = this.keepTail(combined, limitChars);
    outcome.isOutputCut = outcome.isOutputCut || outcome.output.length < combined.length;
  }

  /**
   * Kills every running child with its whole tree, and refuses to start any more.
   *
   * @returns once every child has exited. It never rejects.
   */
  async stopAll(): Promise<void> {
    this.isStopping = true;
    await Promise.all([...this.activeChildren].map((activeChild) => this.killTree(activeChild)));
  }

  /**
   * Kills every running child with its whole tree at once, synchronously, with no grace period,
   * and refuses to start any more.
   *
   * @remarks
   * The emergency path for a second interrupt, when stainlex is about to exit and cannot wait: on
   * POSIX each child's process group is sent `SIGKILL`; on Windows `taskkill /T /F` is run to
   * completion for each tree. A graceful {@link stopAll} still in its grace period is overtaken.
   */
  killAllNow(): void {
    this.isStopping = true;
    for (const { child } of this.activeChildren) {
      const { pid } = child;
      if (pid === undefined) {
        continue;
      }
      if (isWindows) {
        spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], {
          stdio: 'ignore',
          windowsHide: true,
        });
      } else {
        this.signal(-pid, 'SIGKILL');
      }
      child.kill('SIGKILL');
    }
  }

  /**
   * Kills a child and every process it started.
   *
   * @returns once the child has exited.
   */
  private async killTree(activeChild: IActiveChildProcess): Promise<void> {
    const { pid } = activeChild.child;
    if (pid === undefined) {
      return;
    }
    if (isWindows) {
      await this.runTaskkill(pid);
      activeChild.child.kill('SIGKILL');
    } else {
      this.signal(pid, 'SIGTERM');
      const grace = new AbortController();
      await Promise.race([
        activeChild.closed,
        delay(this.killGraceMs, undefined, { signal: grace.signal }).catch(() => undefined),
      ]);
      grace.abort();
      // Always, even when the child exited in time: its workers may still be running in its group.
      this.signal(-pid, 'SIGKILL');
    }
    await activeChild.closed;
  }

  /**
   * Runs `taskkill /T /F` on a process tree and waits for it to finish.
   *
   * @remarks
   * A `taskkill` that cannot start, whether its spawn emits the error or throws it (`EPERM`, see
   * {@link trySpawnChild}), resolves rather than rejects, so a stop never rejects; the caller then
   * kills the child itself.
   */
  private runTaskkill(pid: number): Promise<void> {
    return new Promise((resolve) => {
      try {
        spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
          .once('error', () => resolve())
          .once('close', () => resolve());
      } catch {
        resolve();
      }
    });
  }

  /**
   * Sends a signal to a process, or to a process group when `pid` is negative.
   *
   * @remarks
   * A process or group that has already exited is the outcome wanted, not an error.
   */
  private signal(pid: number, signal: NodeJS.Signals): void {
    try {
      process.kill(pid, signal);
    } catch {
      // Already gone.
    }
  }

  /**
   * Keeps the end of a text, never starting it with half a character.
   */
  private keepTail(text: string, limitChars: number): string {
    const tail = text.slice(-limitChars);
    return leadingLowSurrogatePattern.test(tail) ? tail.slice(1) : tail;
  }
}
