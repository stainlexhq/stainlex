import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { checkEnvironmentLockName } from '../constants/python-check-environment.constant.js';
import type { ICheckEnvironmentLockOwner } from '../interfaces/i-check-environment-lock-owner.js';
import {
  acquireCheckEnvironmentLock,
  resolveTakeoverPath,
} from './check-environment-lock.function.js';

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

describe('acquireCheckEnvironmentLock (M18 task 1350, fix round 1)', () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-check-lock-'));
  let counter = 0;
  let deadPid = 0;

  /** A fresh environment folder for one case. */
  function createDirectory(): string {
    counter += 1;
    const directory = join(root, `env-${String(counter)}`);
    mkdirSync(directory);
    return directory;
  }

  /** Writes an owner file on this machine: a lock or a takeover file. */
  function writeOwnerFile(path: string, pid: number, token: string): void {
    const owner: ICheckEnvironmentLockOwner = { pid, host: hostname(), token };
    writeFileSync(path, JSON.stringify(owner));
  }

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

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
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
});
