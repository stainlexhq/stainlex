import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { checkEnvironmentLockName } from '../constants/python-check-environment.constant.js';
import type { ICheckEnvironmentLockOwner } from '../interfaces/i-check-environment-lock-owner.js';
import { acquireCheckEnvironmentLock } from './check-environment-lock.function.js';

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

  /** Writes a lock left by a build that was hard-killed on this machine. */
  function writeDeadLock(directory: string): void {
    const owner: ICheckEnvironmentLockOwner = {
      pid: deadPid,
      host: hostname(),
      token: 'killed-build',
    };
    writeFileSync(join(directory, checkEnvironmentLockName), JSON.stringify(owner));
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
});
