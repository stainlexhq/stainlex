import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import type * as FsPromisesModule from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

/** Lets a case act at the moment a waiter, already sure a lock is stale, goes to claim its takeover file. */
const claimHook = vi.hoisted(() => ({ beforeTakeoverClaim: null as (() => void) | null }));

/** Counts how often each PID's start time is read through the reader the lock uses. */
const startTimeReads = vi.hoisted(() => ({
  byPid: new Map<number, number>(),
  /** Answers a read instead of the operating system, when a case sets it. */
  answer: null as ((pid: number) => IProcessReading) | null,
}));

vi.mock('./process-start-time.function.js', async (importOriginal) => {
  const original = await importOriginal<typeof StartTimeModule>();
  return {
    ...original,
    readProcessReading: (pid: number): Promise<IProcessReading> => {
      startTimeReads.byPid.set(pid, (startTimeReads.byPid.get(pid) ?? 0) + 1);
      return startTimeReads.answer === null
        ? original.readProcessReading(pid)
        : Promise.resolve(startTimeReads.answer(pid));
    },
  };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof FsPromisesModule>();
  return {
    ...original,
    open: (...args: Parameters<typeof original.open>): ReturnType<typeof original.open> => {
      if (String(args[0]).includes('check.lock.takeover')) {
        claimHook.beforeTakeoverClaim?.();
      }
      return original.open(...args);
    },
  };
});

import type * as StartTimeModule from './process-start-time.function.js';
import {
  checkEnvironmentLockName,
  checkEnvironmentLockPollMs,
  checkEnvironmentStaleLockMs,
  checkEnvironmentStartTimeCacheMs,
  checkEnvironmentStartTimeToleranceMs,
} from '../constants/python-check-environment.constant.js';
import type { IProcessReading } from '../interfaces/i-process-reading.js';
import type { ICheckEnvironmentLockOwner } from '../interfaces/i-check-environment-lock-owner.js';
import {
  acquireCheckEnvironmentLock,
  resolveTakeoverPath,
} from './check-environment-lock.function.js';
import {
  readOwnProcessStart,
  readOwnProcessTicks,
  readProcessReading,
} from './process-start-time.function.js';

/** Starts a Node process that exits at once, and resolves with its ID once it has: a PID that is not alive. */
function findDeadPid(): Promise<number> {
  const child = spawn(process.execPath, ['-e', '0']);
  return new Promise((resolve) => child.on('exit', () => resolve(child.pid ?? 0)));
}

/** Reads the owner a lock file holds. */
function readLockOwner(directory: string): ICheckEnvironmentLockOwner {
  return JSON.parse(
    readFileSync(join(directory, checkEnvironmentLockName), 'utf8'),
  ) as ICheckEnvironmentLockOwner;
}

/** Tells whether a promise has settled, without waiting for it. */
async function isSettled(promise: Promise<unknown>): Promise<boolean> {
  const pending = Symbol('pending');
  return (await Promise.race([promise, Promise.resolve(pending)])) !== pending;
}

const root = mkdtempSync(join(tmpdir(), 'stainlex-check-lock-'));
let counter = 0;

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A fresh environment folder for one case. */
function createDirectory(): string {
  counter += 1;
  const directory = join(root, `env-${String(counter)}`);
  mkdirSync(directory);
  return directory;
}

/** Writes an owner file on this machine: a lock or a takeover file. */
function writeOwnerFile(path: string, pid: number, token: string): void {
  const owner: ICheckEnvironmentLockOwner = {
    pid,
    host: hostname(),
    token,
    processStart: null,
    processTicks: null,
  };
  writeFileSync(path, JSON.stringify(owner));
}

/** Sets a file's modification time to a number of milliseconds ago. */
function ageFile(path: string, ageMs: number): void {
  const then = new Date(Date.now() - ageMs);
  utimesSync(path, then, then);
}

describe('acquireCheckEnvironmentLock (M18 task 1350, fix round 1)', () => {
  let deadPid = 0;

  /** Writes a lock left by a build that was hard-killed on this machine. */
  function writeDeadLock(directory: string): void {
    writeOwnerFile(join(directory, checkEnvironmentLockName), deadPid, 'killed-build');
  }

  /** The first takeover file of the dead lock {@link writeDeadLock} writes. */
  function resolveFirstTakeoverPath(directory: string): string {
    return resolveTakeoverPath(directory, 'lock:killed-build');
  }

  beforeAll(async () => {
    deadPid = await findDeadPid();
  });

  it('records this process as the owner, and deletes the lock on release', async () => {
    const directory = createDirectory();

    const release = await acquireCheckEnvironmentLock(directory, () => undefined);

    expect(readLockOwner(directory)).toMatchObject({ pid: process.pid, host: hostname() });
    await release();
    expect(existsSync(join(directory, checkEnvironmentLockName))).toBe(false);
  });

  it('takes over at once a lock whose process is gone, without waiting or announcing a wait', async () => {
    const directory = createDirectory();
    writeDeadLock(directory);
    const onWaiting = vi.fn();

    const release = await acquireCheckEnvironmentLock(directory, onWaiting);

    expect(readLockOwner(directory)).toMatchObject({ pid: process.pid });
    expect(readLockOwner(directory).token).not.toBe('killed-build');
    expect(onWaiting).not.toHaveBeenCalled();
    await release();
  });

  it('lets only one of two waiters take a stale lock over; the other waits, announces it once, then gets it', async () => {
    const directory = createDirectory();
    writeDeadLock(directory);
    const firstWaiting = vi.fn();
    const secondWaiting = vi.fn();

    const first = acquireCheckEnvironmentLock(directory, firstWaiting);
    const second = acquireCheckEnvironmentLock(directory, secondWaiting);
    const winner = await Promise.race([first, second]);
    await new Promise((resolve) => setTimeout(resolve, 1_200));

    const settled = [await isSettled(first), await isSettled(second)];
    expect(settled.filter((isDone) => isDone)).toHaveLength(1);
    const holdingToken = readLockOwner(directory).token;
    expect(firstWaiting.mock.calls.length + secondWaiting.mock.calls.length).toBe(1);

    await winner();
    const loser = await (settled[0] === true ? second : first);
    expect(readLockOwner(directory).token).not.toBe(holdingToken);
    await loser();
    expect(existsSync(join(directory, checkEnvironmentLockName))).toBe(false);
  });

  it('never deletes a lock another hold took over', async () => {
    const directory = createDirectory();
    const release = await acquireCheckEnvironmentLock(directory, () => undefined);
    const other: ICheckEnvironmentLockOwner = {
      pid: process.pid,
      host: hostname(),
      token: 'other-hold',
      processStart: null,
      processTicks: null,
    };
    writeFileSync(join(directory, checkEnvironmentLockName), JSON.stringify(other));

    await release();

    expect(readLockOwner(directory).token).toBe('other-hold');
  });
  it("passes over and then removes a dead takeover owner's file, without waiting (fix round 3)", async () => {
    const directory = createDirectory();
    writeDeadLock(directory);
    writeOwnerFile(resolveFirstTakeoverPath(directory), deadPid, 'killed-waiter');
    const onWaiting = vi.fn();

    const release = await acquireCheckEnvironmentLock(directory, onWaiting);

    expect(readLockOwner(directory)).toMatchObject({ pid: process.pid });
    expect(onWaiting).not.toHaveBeenCalled();
    expect(readdirSync(directory)).toEqual([checkEnvironmentLockName]);
    await release();
  });

  it("never removes a live takeover owner's file: it waits, announces it once, and takes over once it is gone", async () => {
    const directory = createDirectory();
    writeDeadLock(directory);
    const liveTakeoverPath = resolveFirstTakeoverPath(directory);
    writeOwnerFile(liveTakeoverPath, process.pid, 'live-waiter');
    const onWaiting = vi.fn();

    const acquiring = acquireCheckEnvironmentLock(directory, onWaiting);
    await new Promise((resolve) => setTimeout(resolve, 1_200));

    expect(await isSettled(acquiring)).toBe(false);
    expect(existsSync(liveTakeoverPath)).toBe(true);
    expect(readLockOwner(directory).token).toBe('killed-build');
    expect(onWaiting).toHaveBeenCalledTimes(1);
    rmSync(liveTakeoverPath);
    const release = await acquiring;
    expect(readLockOwner(directory)).toMatchObject({ pid: process.pid });
    await release();
  });

  it("leaves a third waiter's fresh takeover file alone after a dead one, and lets only that waiter replace the lock", async () => {
    const directory = createDirectory();
    writeDeadLock(directory);
    // A waiter died holding the first takeover file; a third waiter has since taken the next name and is live.
    writeOwnerFile(resolveFirstTakeoverPath(directory), deadPid, 'killed-waiter');
    const thirdWaiterPath = resolveTakeoverPath(
      directory,
      'takeover:killed-waiter:lock:killed-build',
    );
    writeOwnerFile(thirdWaiterPath, process.pid, 'third-waiter');

    const acquiring = acquireCheckEnvironmentLock(directory, () => undefined);
    await new Promise((resolve) => setTimeout(resolve, 1_200));

    expect(await isSettled(acquiring)).toBe(false);
    expect(existsSync(thirdWaiterPath)).toBe(true);
    expect(readLockOwner(directory).token).toBe('killed-build');
    // The third waiter replaces the lock under its file, then gives both up.
    writeOwnerFile(join(directory, checkEnvironmentLockName), process.pid, 'third-waiter');
    rmSync(thirdWaiterPath);
    await new Promise((resolve) => setTimeout(resolve, 1_200));
    expect(await isSettled(acquiring)).toBe(false);
    rmSync(join(directory, checkEnvironmentLockName));
    const release = await acquiring;
    expect(readLockOwner(directory)).toMatchObject({ pid: process.pid });
    await release();
  });

  it('never lets two of three racing waiters hold a stale lock at once, with a dead takeover in the way', async () => {
    for (let round = 0; round < 5; round += 1) {
      const directory = createDirectory();
      writeDeadLock(directory);
      writeOwnerFile(resolveFirstTakeoverPath(directory), deadPid, 'killed-waiter');
      let holders = 0;
      let mostHolders = 0;

      await Promise.all(
        [0, 1, 2].map(async () => {
          const release = await acquireCheckEnvironmentLock(directory, () => undefined);
          holders += 1;
          mostHolders = Math.max(mostHolders, holders);
          await new Promise((resolve) => setTimeout(resolve, 20));
          holders -= 1;
          await release();
        }),
      );

      expect(mostHolders).toBe(1);
      expect(readdirSync(directory)).toEqual([]);
    }
  }, 60_000);

  it('takes over an unreadable lock that is older than the stale limit, without waiting', async () => {
    const directory = createDirectory();
    const lockPath = join(directory, checkEnvironmentLockName);
    writeFileSync(lockPath, '');
    ageFile(lockPath, 2 * checkEnvironmentStaleLockMs);
    const onWaiting = vi.fn();

    const release = await acquireCheckEnvironmentLock(directory, onWaiting);

    expect(readLockOwner(directory)).toMatchObject({ pid: process.pid });
    expect(onWaiting).not.toHaveBeenCalled();
    await release();
  });

  it('never overwrites a new lock when a waiter that read an unreadable one stalled (task 1358, F1)', async () => {
    const directory = createDirectory();
    const lockPath = join(directory, checkEnvironmentLockName);
    writeFileSync(lockPath, '');
    ageFile(lockPath, 2 * checkEnvironmentStaleLockMs);
    // While the waiter stalls, the stale lock is taken over, released, and a new build creates its lock, still empty.
    claimHook.beforeTakeoverClaim = (): void => {
      claimHook.beforeTakeoverClaim = null;
      rmSync(lockPath);
      writeFileSync(lockPath, '');
    };

    const acquiring = acquireCheckEnvironmentLock(directory, () => undefined);
    await new Promise((resolve) => setTimeout(resolve, 1_200));

    expect(await isSettled(acquiring)).toBe(false);
    expect(readFileSync(lockPath, 'utf8')).toBe('');
    rmSync(lockPath);
    const release = await acquiring;
    expect(readLockOwner(directory)).toMatchObject({ pid: process.pid });
    await release();
  });

  it('removes takeover files older than an hour that a crash left, and keeps a fresh one (task 1358, F2)', async () => {
    const directory = createDirectory();
    writeDeadLock(directory);
    const leftoverPath = resolveTakeoverPath(directory, 'lock:an-earlier-lock');
    const chainedLeftoverPath = resolveTakeoverPath(directory, 'takeover:x:lock:an-earlier-lock');
    const freshPath = resolveTakeoverPath(directory, 'lock:a-live-waiters-lock');
    for (const path of [leftoverPath, chainedLeftoverPath]) {
      writeOwnerFile(path, deadPid, 'killed-waiter');
      ageFile(path, 2 * checkEnvironmentStaleLockMs);
    }
    writeOwnerFile(freshPath, process.pid, 'live-waiter');

    const release = await acquireCheckEnvironmentLock(directory, () => undefined);

    expect(existsSync(leftoverPath)).toBe(false);
    expect(existsSync(chainedLeftoverPath)).toBe(false);
    expect(existsSync(freshPath)).toBe(true);
    await release();
  });

  it('removes the leftovers on a free lock too', async () => {
    const directory = createDirectory();
    const leftoverPath = resolveTakeoverPath(directory, 'lock:an-earlier-lock');
    writeOwnerFile(leftoverPath, deadPid, 'killed-waiter');
    ageFile(leftoverPath, 2 * checkEnvironmentStaleLockMs);

    const release = await acquireCheckEnvironmentLock(directory, () => undefined);

    expect(existsSync(leftoverPath)).toBe(false);
    await release();
  });
});

describe('acquireCheckEnvironmentLock process identity (M18 task 1358, F3)', () => {
  it('records this process start time in the lock (task 1358, F3)', async () => {
    const directory = createDirectory();
    startTimeReads.byPid.clear();

    const release = await acquireCheckEnvironmentLock(directory, () => undefined);

    expect(
      Math.abs((readLockOwner(directory).processStart ?? 0) - readOwnProcessStart()),
    ).toBeLessThan(1_000);
    expect(startTimeReads.byPid.get(process.pid)).toBeUndefined();
    await release();
  });

  it('records the same start after the wall clock moves, and a waiter reading the OS start keeps waiting (task 1358, fix round 2)', async () => {
    const directory = createDirectory();
    const lockPath = join(directory, checkEnvironmentLockName);
    const osStart = readOwnProcessStart();
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => undefined, 60000)']);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 60 * 1000);
    try {
      const releaseOwn = await acquireCheckEnvironmentLock(directory, () => undefined);
      const recorded = readLockOwner(directory).processStart;
      await releaseOwn();
      clock.mockRestore();

      expect(recorded).toBe(osStart);
      // The same record as another live process's, whose start the operating system still reports as osStart.
      const childPid = child.pid ?? 0;
      const lockOwner: ICheckEnvironmentLockOwner = {
        pid: childPid,
        host: hostname(),
        token: 'slept-hold',
        processStart: recorded,
        processTicks: null,
      };
      writeFileSync(lockPath, JSON.stringify(lockOwner));
      startTimeReads.answer = (pid): IProcessReading => ({
        startTimeMs: pid === childPid ? osStart : null,
        ticks: null,
      });

      const acquiring = acquireCheckEnvironmentLock(directory, () => undefined);
      await new Promise((resolve) => setTimeout(resolve, 1_200));

      expect(await isSettled(acquiring)).toBe(false);
      expect(readLockOwner(directory).token).toBe('slept-hold');
      rmSync(lockPath);
      await (
        await acquiring
      )();
    } finally {
      clock.mockRestore();
      startTimeReads.answer = null;
      child.kill();
    }
  });

  it('takes over at once a lock whose PID is alive but now belongs to another process', async () => {
    const directory = createDirectory();
    const lockOwner: ICheckEnvironmentLockOwner = {
      pid: process.pid,
      host: hostname(),
      token: 'reused-pid',
      processStart: 0,
      processTicks: null,
    };
    writeFileSync(join(directory, checkEnvironmentLockName), JSON.stringify(lockOwner));
    const onWaiting = vi.fn();

    const release = await acquireCheckEnvironmentLock(directory, onWaiting);

    expect(readLockOwner(directory).token).not.toBe('reused-pid');
    expect(onWaiting).not.toHaveBeenCalled();
    await release();
  });

  it('waits for a live owner whose start time matches, however old the lock is', async () => {
    const directory = createDirectory();
    const processStart = readOwnProcessStart();
    const lockPath = join(directory, checkEnvironmentLockName);
    const lockOwner: ICheckEnvironmentLockOwner = {
      pid: process.pid,
      host: hostname(),
      token: 'live-hold',
      processStart,
      processTicks: null,
    };
    writeFileSync(lockPath, JSON.stringify(lockOwner));
    ageFile(lockPath, 2 * checkEnvironmentStaleLockMs);

    const acquiring = acquireCheckEnvironmentLock(directory, () => undefined);
    await new Promise((resolve) => setTimeout(resolve, 1_200));

    expect(await isSettled(acquiring)).toBe(false);
    expect(readLockOwner(directory).token).toBe('live-hold');
    rmSync(lockPath);
    await (
      await acquiring
    )();
  });

  it('bounds a live owner with no recorded start time to one hold of the stale limit', async () => {
    const directory = createDirectory();
    const lockPath = join(directory, checkEnvironmentLockName);
    writeOwnerFile(lockPath, process.pid, 'unknown-start');
    ageFile(lockPath, 2 * checkEnvironmentStaleLockMs);
    const onWaiting = vi.fn();

    const release = await acquireCheckEnvironmentLock(directory, onWaiting);

    expect(readLockOwner(directory).token).not.toBe('unknown-start');
    expect(onWaiting).not.toHaveBeenCalled();
    await release();
  });

  /** Writes a lock held by a live process (a child), recording a start time. */
  function writeChildLock(
    directory: string,
    pid: number,
    token: string,
    processStart: number,
  ): void {
    const lockOwner: ICheckEnvironmentLockOwner = {
      pid,
      host: hostname(),
      token,
      processStart,
      processTicks: null,
    };
    writeFileSync(join(directory, checkEnvironmentLockName), JSON.stringify(lockOwner));
  }

  /** Runs a case with a live child process whose start time the lock code is told, then cleans up. */
  async function withChildOwner(run: (childPid: number) => Promise<void>): Promise<void> {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => undefined, 60000)']);
    try {
      await run(child.pid ?? 0);
    } finally {
      startTimeReads.answer = null;
      child.kill();
    }
  }

  it("never calls a new hold on a reused PID stale because the old hold's start time was cached (task 1358, D1)", async () => {
    const directory = createDirectory();
    const lockPath = join(directory, checkEnvironmentLockName);
    await withChildOwner(async (pid) => {
      let liveStart = 1_000_000;
      startTimeReads.answer = (): IProcessReading => ({ startTimeMs: liveStart, ticks: null });
      writeChildLock(directory, pid, 'owner-x', 1_000_000);

      const acquiring = acquireCheckEnvironmentLock(directory, () => undefined);
      await new Promise((resolve) => setTimeout(resolve, 700));
      // X exits and Y, a new build, gets the same PID and takes the lock.
      liveStart = 9_000_000;
      writeChildLock(directory, pid, 'owner-y', 9_000_000);
      await new Promise((resolve) => setTimeout(resolve, 1_200));

      expect(await isSettled(acquiring)).toBe(false);
      expect(readLockOwner(directory).token).toBe('owner-y');
      rmSync(lockPath);
      await (
        await acquiring
      )();
    });
  }, 30_000);

  it('stops waiting for a PID reused after a matching read, once the cached read is old (task 1358, D1)', async () => {
    const directory = createDirectory();
    const realNow = Date.now.bind(Date);
    let clockOffsetMs = 0;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + clockOffsetMs);
    try {
      await withChildOwner(async (pid) => {
        let liveStart = 1_000_000;
        startTimeReads.answer = (): IProcessReading => ({ startTimeMs: liveStart, ticks: null });
        writeChildLock(directory, pid, 'owner-a', 1_000_000);

        const acquiring = acquireCheckEnvironmentLock(directory, () => undefined);
        await new Promise((resolve) => setTimeout(resolve, 1_200));
        // The owner is killed and its PID is reused by another process.
        liveStart = 9_000_000;
        expect(await isSettled(acquiring)).toBe(false);
        clockOffsetMs = checkEnvironmentStartTimeCacheMs + 1_000;
        const release = await acquiring;

        expect(readLockOwner(directory).token).not.toBe('owner-a');
        await release();
      });
    } finally {
      clock.mockRestore();
    }
  }, 30_000);

  it.each([
    [checkEnvironmentStartTimeToleranceMs, true],
    [checkEnvironmentStartTimeToleranceMs + 1, false],
    [-checkEnvironmentStartTimeToleranceMs, true],
    [-checkEnvironmentStartTimeToleranceMs - 1, false],
  ])(
    'compares start times within the tolerance: a difference of %i ms keeps waiting is %s',
    async (difference, isSameProcess) => {
      const directory = createDirectory();
      const lockPath = join(directory, checkEnvironmentLockName);
      await withChildOwner(async (pid) => {
        startTimeReads.answer = (): IProcessReading => ({
          startTimeMs: 5_000_000 + difference,
          ticks: null,
        });
        writeChildLock(directory, pid, 'owner-t', 5_000_000);

        const acquiring = acquireCheckEnvironmentLock(directory, () => undefined);
        await new Promise((resolve) => setTimeout(resolve, 900));

        expect(await isSettled(acquiring)).toBe(!isSameProcess);
        if (isSameProcess) {
          rmSync(lockPath);
        }
        await (
          await acquiring
        )();
      });
    },
    30_000,
  );

  /** Writes a lock held by a live child that recorded an exact Linux identity. */
  function writeTicksLock(directory: string, pid: number, ticks: string): void {
    const lockOwner: ICheckEnvironmentLockOwner = {
      pid,
      host: hostname(),
      token: 'owner-ticks',
      processStart: null,
      processTicks: ticks,
    };
    writeFileSync(join(directory, checkEnvironmentLockName), JSON.stringify(lockOwner));
  }

  it('records this process exact Linux identity in the lock, and none elsewhere (task 1358, F3)', async () => {
    const directory = createDirectory();

    const release = await acquireCheckEnvironmentLock(directory, () => undefined);

    expect(readLockOwner(directory).processTicks).toBe(await readOwnProcessTicks());
    expect(readLockOwner(directory).processTicks === null).toBe(process.platform !== 'linux');
    await release();
  });

  it('compares the exact Linux identity: a different one takes the lock over at once, the same one waits', async () => {
    await withChildOwner(async (pid) => {
      const reusedDirectory = createDirectory();
      startTimeReads.answer = (): IProcessReading => ({ startTimeMs: null, ticks: 'boot-1:2001' });
      writeTicksLock(reusedDirectory, pid, 'boot-1:2000');
      const release = await acquireCheckEnvironmentLock(reusedDirectory, () => undefined);
      expect(readLockOwner(reusedDirectory).token).not.toBe('owner-ticks');
      await release();

      const liveDirectory = createDirectory();
      startTimeReads.answer = (): IProcessReading => ({ startTimeMs: null, ticks: 'boot-1:2000' });
      writeTicksLock(liveDirectory, pid, 'boot-1:2000');
      const acquiring = acquireCheckEnvironmentLock(liveDirectory, () => undefined);
      await new Promise((resolve) => setTimeout(resolve, 900));
      expect(await isSettled(acquiring)).toBe(false);
      rmSync(join(liveDirectory, checkEnvironmentLockName));
      await (
        await acquiring
      )();
    });
  }, 30_000);

  it("reads a waited-on owner's start time once over ten polls (task 1358, F3)", async () => {
    const directory = createDirectory();
    const lockPath = join(directory, checkEnvironmentLockName);
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => undefined, 60000)']);
    try {
      const childPid = child.pid ?? 0;
      const childReading = await readProcessReading(childPid);
      const lockOwner: ICheckEnvironmentLockOwner = {
        pid: childPid,
        host: hostname(),
        token: 'child-hold',
        processStart: childReading.startTimeMs,
        processTicks: childReading.ticks,
      };
      writeFileSync(lockPath, JSON.stringify(lockOwner));
      startTimeReads.byPid.clear();

      const acquiring = acquireCheckEnvironmentLock(directory, () => undefined);
      // A slow runner may not have read anything yet: count the ten polls from the first read, not from the start.
      await vi.waitFor(() => expect(startTimeReads.byPid.get(childPid)).toBe(1), {
        timeout: 20_000,
      });
      await new Promise((resolve) => setTimeout(resolve, 10 * checkEnvironmentLockPollMs));

      expect(await isSettled(acquiring)).toBe(false);
      expect(startTimeReads.byPid.get(childPid)).toBe(1);
      rmSync(lockPath);
      await (
        await acquiring
      )();
    } finally {
      child.kill();
    }
  }, 60_000);
});
