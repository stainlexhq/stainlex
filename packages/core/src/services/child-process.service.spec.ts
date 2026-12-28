import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import type { ILaunchedProcess, ILaunchRequest } from '@stainlex/mock-server';
import type { IChildProcessOutcome, IChildProcessRequest } from '@stainlex/writer-kit';

import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';

/**
 * A child that starts a long-running grandchild, records the grandchild's PID in the file named by
 * its first argument, ignores `SIGTERM` (the worst case: only the group `SIGKILL` stops it on POSIX)
 * and then runs forever.
 *
 * @remarks
 * The PID is written to a temporary file and renamed into place, so the file appears whole. Written
 * in place, it exists (empty) before the PID is in it, and a loaded machine let a spec that saw it
 * read `''`, `Number('')` being `0`, which no process is (M4 task 327).
 */
const parentOfGrandchildScript = [
  "const { spawn } = require('node:child_process');",
  "const { renameSync, writeFileSync } = require('node:fs');",
  "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
  "writeFileSync(process.argv[1] + '.tmp', String(grandchild.pid));",
  "renameSync(process.argv[1] + '.tmp', process.argv[1]);",
  "process.on('SIGTERM', () => {});",
  'setInterval(() => {}, 1000);',
].join('\n');

/** Generous for a Node start, far below the spec's own timeout. */
const settleTimeoutMs = 15_000;

/**
 * Says whether a process is still running.
 *
 * @param pid - the process.
 * @returns `false` once it has gone.
 */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Waits until a condition holds, or the time runs out.
 *
 * @param condition - what to wait for.
 * @returns whether it held in time.
 */
async function waitFor(condition: () => boolean): Promise<boolean> {
  const deadline = Date.now() + settleTimeoutMs;
  while (Date.now() < deadline) {
    if (condition()) {
      return true;
    }
    await delay(100);
  }
  return condition();
}

/**
 * Waits for the PID a child records, or for the child to end without recording one.
 *
 * @param pidFile - the file the child writes its grandchild's PID to.
 * @param ended - settles, with how the child ended, once it has.
 * @returns the PID.
 * @throws Error naming how the child ended, such as a `spawn EPERM`, when it never recorded a PID, so a
 *   child that could not start fails as that, not as a PID that never appeared.
 */
async function waitForPid(pidFile: string, ended: Promise<string>): Promise<number> {
  const endings: string[] = [];
  void ended.then((how) => endings.push(how));
  await waitFor(() => existsSync(pidFile) || endings.length > 0);
  if (!existsSync(pidFile)) {
    throw new Error(`the child recorded no PID: ${endings[0] ?? 'still running, past the wait'}`);
  }
  return Number(readFileSync(pidFile, 'utf8'));
}

/**
 * Says how a run ended, for a failure message.
 *
 * @param outcome - the run's outcome.
 * @returns its spawn error, or its exit code and signal.
 */
function describeOutcome(outcome: IChildProcessOutcome): string {
  return (
    outcome.spawnError ??
    `exited ${String(outcome.exitCode)} (${String(outcome.signal)}): ${outcome.output}`
  );
}

/**
 * Says how a launched process ended, for a failure message.
 *
 * @param launched - the process.
 * @returns settles once it has exited, with everything it printed (a spawn error among it).
 */
async function describeLaunchEnd(launched: ILaunchedProcess): Promise<string> {
  const chunks: string[] = [];
  launched.onOutput((chunk) => chunks.push(chunk));
  await launched.exited;
  return `exited: ${chunks.join('')}`;
}

describe('ChildProcessService', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-child-process-'));
  let counter = 0;
  /** The services the launch cases create, killed after each case even when an assertion failed. */
  const launchingServices: ChildProcessService[] = [];

  afterEach(() => {
    launchingServices.splice(0).forEach((service) => {
      service.killAllNow();
    });
  });

  afterAll(() => {
    // A killed child can hold its directory on Windows (EPERM, EBUSY) for longer than half a second when the
    // machine is loaded: retry for up to about 6 s (rmSync backs off linearly from retryDelay).
    rmSync(temporaryRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  /** A request to run a Node script with one argument. */
  function nodeScript(
    script: string,
    argument: string,
    overrides: Partial<IChildProcessRequest> = {},
  ): IChildProcessRequest {
    return {
      command: process.execPath,
      args: ['-e', script, argument],
      cwd: temporaryRoot,
      environment: {},
      timeoutMs: 60_000,
      outputLimitChars: 1_000,
      isEnvironmentIsolated: false,
      ...overrides,
    };
  }

  /** A fresh path for a child to write its grandchild's PID to. */
  function nextPidFile(): string {
    counter += 1;
    return join(temporaryRoot, `grandchild-${counter}.pid`);
  }

  it.each([
    ['exactly fills the limit', 2_000, false],
    ['is one character over the limit', 2_001, true],
  ])('says the output was cut only when it was: output that %s', async (_label, length, isCut) => {
    const service = new ChildProcessService(new EnvService(), 1_000);
    const script = `process.stdout.write('first line\\n' + 'x'.repeat(${length - 11}));`;

    const outcome = await service.run(nodeScript(script, '', { outputLimitChars: 2_000 }));

    expect(outcome.isOutputCut).toBe(isCut);
    expect(outcome.output.startsWith('first line\n')).toBe(!isCut);
    expect(outcome.outputChars).toBe(length);
  });

  it('writes the request stdin to the child and closes it, and gives a child with none an empty input', async () => {
    const service = new ChildProcessService(new EnvService(), 1_000);
    const script =
      "let text = ''; process.stdin.on('data', (chunk) => { text += chunk; }).on('end', () => process.stdout.write('[' + text + ']'));";

    const fed = await service.run(nodeScript(script, '', { stdin: 'a\r\nb' }));
    const unfed = await service.run(nodeScript(script, ''));

    expect(fed.stdout).toBe('[a\r\nb]');
    expect(unfed.stdout).toBe('[]');
  });

  it('gives a child with no stdin request the null device, not a pipe', async () => {
    const service = new ChildProcessService(new EnvService(), 1_000);
    const script =
      "process.stdout.write(String(require('node:fs').fstatSync(0).isCharacterDevice()));";

    const fed = await service.run(nodeScript(script, '', { stdin: '' }));
    const unfed = await service.run(nodeScript(script, ''));

    expect(fed.stdout).toBe('false');
    expect(unfed.stdout).toBe('true');
  });

  it("an isolated child does not see a parent's HTTP_PROXY", async () => {
    vi.stubEnv('HTTP_PROXY', 'http://proxy.invalid:8080');
    const service = new ChildProcessService(new EnvService(), 1_000);
    const script =
      "process.stdout.write(String(process.env.HTTP_PROXY) + '|' + process.env.ACME_API_KEY);";

    try {
      const inherited = await service.run(
        nodeScript(script, '', { environment: { ACME_API_KEY: 'k' } }),
      );
      const isolated = await service.run(
        nodeScript(script, '', { environment: { ACME_API_KEY: 'k' }, isEnvironmentIsolated: true }),
      );

      expect(inherited.stdout).toBe('http://proxy.invalid:8080|k');
      expect(isolated.stdout).toBe('undefined|k');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('gives every child of an offline run, and no other, variables that refuse a download', async () => {
    vi.stubEnv('GOPROXY', 'https://proxy.invalid');
    const service = new ChildProcessService(new EnvService(), 1_000);
    const request = nodeScript(
      'process.stdout.write([process.env.GOPROXY, process.env.GONOPROXY, process.env.GOTOOLCHAIN].join())',
      '',
      { environment: { GONOPROXY: 'example.invalid/*', GOTOOLCHAIN: 'auto' } },
    );

    try {
      const [offline, isolated, online] = await Promise.all([
        service.runOffline(() => service.run(request)),
        service.runOffline(() => service.run({ ...request, isEnvironmentIsolated: true })),
        service.run(request),
      ]);

      expect(offline.stdout).toBe('off,none,local');
      expect(isolated.stdout).toBe('off,none,local');
      expect(online.stdout).toBe('https://proxy.invalid,example.invalid/*,auto');
      expect(service.isOffline).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps the head of the combined output as well as its tail, and counts every character', async () => {
    const service = new ChildProcessService(new EnvService(), 1_000);
    const script = "process.stdout.write('begin ' + 'x'.repeat(5000) + ' end');";

    const outcome = await service.run(nodeScript(script, '', { outputLimitChars: 100 }));

    expect(outcome.outputHead).toHaveLength(100);
    expect(outcome.outputHead.startsWith('begin ')).toBe(true);
    expect(outcome.output.endsWith(' end')).toBe(true);
    expect(outcome.outputChars).toBe(5010);
  });

  it('keeps only a bounded tail of each stream, never splitting a character', async () => {
    const service = new ChildProcessService(new EnvService(), 1_000);
    const script =
      "process.stdout.write('é'.repeat(50000) + '😀'.repeat(50000) + 'END'); process.stderr.write('warn');";

    const outcome = await service.run(nodeScript(script, '', { outputLimitChars: 101 }));

    expect(outcome.exitCode).toBe(0);
    expect(outcome.stdout.length).toBeLessThanOrEqual(101);
    expect(outcome.stdout.endsWith('😀END')).toBe(true);
    expect(outcome.stdout).not.toContain('�');
    expect(outcome.stdout).not.toMatch(/^[\uDC00-\uDFFF]/);
    expect(outcome.stderr).toBe('warn');
    expect(outcome.output.length).toBeLessThanOrEqual(101);
  });

  it(
    'stopAll kills a running child and the grandchild it started, and refuses new children',
    { timeout: 60_000 },
    async () => {
      const service = new ChildProcessService(new EnvService(), 1_000);
      const pidFile = nextPidFile();
      const running = service.run(nodeScript(parentOfGrandchildScript, pidFile));
      const grandchildPid = await waitForPid(pidFile, running.then(describeOutcome));
      expect(isRunning(grandchildPid)).toBe(true);

      await service.stopAll();
      const outcome = await running;

      expect(outcome.exitCode).not.toBe(0);
      expect(await waitFor(() => !isRunning(grandchildPid))).toBe(true);
      const refused = await service.run(nodeScript('', ''));
      expect(refused.spawnError).toContain('stopping');
    },
  );

  it(
    'killAllNow kills a child and its grandchild at once, even during a graceful stop',
    { timeout: 60_000 },
    async () => {
      // A long grace, so only killAllNow can end the SIGTERM-ignoring child within the test.
      const service = new ChildProcessService(new EnvService(), 600_000);
      const pidFile = nextPidFile();
      const running = service.run(nodeScript(parentOfGrandchildScript, pidFile));
      const grandchildPid = await waitForPid(pidFile, running.then(describeOutcome));
      const stopping = service.stopAll();

      service.killAllNow();

      await running;
      await stopping;
      expect(await waitFor(() => !isRunning(grandchildPid))).toBe(true);
    },
  );

  /**
   * A service for a launch case, killed with everything it launched after the case.
   *
   * @param killGraceMs - the service's grace period after `SIGTERM`.
   */
  function createLaunchingService(killGraceMs: number): ChildProcessService {
    const service = new ChildProcessService(new EnvService(), killGraceMs);
    launchingServices.push(service);
    return service;
  }

  /** A request to launch the grandchild-starting script, recording the grandchild's PID. */
  function launchRequest(pidFile: string): ILaunchRequest {
    return {
      command: process.execPath,
      args: ['-e', parentOfGrandchildScript, pidFile],
      cwd: temporaryRoot,
      environment: {},
    };
  }

  it("stop() on a launched process kills its child's child too", { timeout: 60_000 }, async () => {
    const service = createLaunchingService(1_000);
    const pidFile = nextPidFile();
    const launched = service.launch(launchRequest(pidFile));
    const grandchildPid = await waitForPid(pidFile, describeLaunchEnd(launched));
    expect(isRunning(grandchildPid)).toBe(true);

    await launched.stop();

    expect(launched.hasExited()).toBe(true);
    expect(await waitFor(() => !isRunning(grandchildPid))).toBe(true);
    expect(() => process.kill(grandchildPid, 0)).toThrow();
  });

  it('killAllNow() reaches a launched process', { timeout: 60_000 }, async () => {
    // A long grace, so only killAllNow can end the SIGTERM-ignoring child within the test.
    const service = createLaunchingService(600_000);
    const pidFile = nextPidFile();
    const launched = service.launch(launchRequest(pidFile));
    const grandchildPid = await waitForPid(pidFile, describeLaunchEnd(launched));

    service.killAllNow();

    await launched.exited;
    expect(launched.hasExited()).toBe(true);
    expect(await waitFor(() => !isRunning(grandchildPid))).toBe(true);
  });

  it('hands a launched process its output, and a refused launch its reason, already exited', async () => {
    const service = createLaunchingService(1_000);
    const chunks: string[] = [];
    const launched = service.launch({
      command: process.execPath,
      args: ['-e', "process.stdout.write('out'); process.stderr.write('err');"],
      cwd: temporaryRoot,
      environment: {},
    });
    launched.onOutput((chunk) => chunks.push(chunk));
    await launched.exited;
    await service.stopAll();
    const refusalChunks: string[] = [];

    const refused = service.launch(launchRequest(nextPidFile()));
    refused.onOutput((chunk) => refusalChunks.push(chunk));

    expect(chunks.join('')).toMatch(/^(outerr|errout)$/);
    expect(refused.hasExited()).toBe(true);
    expect(refusalChunks.join('')).toContain('stopping');
  });

  it('a timeout kills the child and the grandchild it started', { timeout: 60_000 }, async () => {
    // The run's limit is on a fake clock, advanced only once the child has recorded its grandchild: on
    // a real clock a loaded machine could reach 3 s before the child had started at all, and the case
    // would test nothing (M4 task 327). `waitFor` and the kill's grace use `node:timers/promises`,
    // which stays real.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const service = new ChildProcessService(new EnvService(), 1_000);
      const pidFile = nextPidFile();
      const running = service.run(
        nodeScript(parentOfGrandchildScript, pidFile, { timeoutMs: 3_000 }),
      );
      const grandchildPid = await waitForPid(pidFile, running.then(describeOutcome));

      vi.advanceTimersByTime(3_000);
      const outcome = await running;

      expect(outcome.timedOut).toBe(true);
      expect(await waitFor(() => !isRunning(grandchildPid))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
