import { open, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import {
  checkEnvironmentLockName,
  checkEnvironmentLockPollMs,
  checkEnvironmentStaleLockMs,
} from '../constants/python-check-environment.constant.js';

/**
 * Takes a check environment's lock, waiting while another build holds it (ruling on task 1350, Q4).
 *
 * @param directory - the environment's folder, which exists.
 * @returns what gives the lock up: it deletes the lock file and never rejects.
 * @throws the file system's error for anything but a lock that is already held.
 * @remarks
 * - The lock is a file created exclusively (`wx`), so of two builds racing for it exactly one wins,
 *   on every platform.
 * - A lock older than {@link checkEnvironmentStaleLockMs} is taken as left by a build that died, and
 *   is deleted before trying again: a crash must not stall every later build of that SDK.
 * - The wait reads the wall clock, which never reaches the output (P3).
 */
export async function acquireCheckEnvironmentLock(directory: string): Promise<() => Promise<void>> {
  const lockPath = join(directory, checkEnvironmentLockName);
  for (;;) {
    if (await tryCreateLock(lockPath)) {
      return () => rm(lockPath, { force: true }).catch(() => undefined);
    }
    const lockStats = await stat(lockPath).catch(() => null);
    const isStale =
      lockStats !== null && Date.now() - lockStats.mtimeMs > checkEnvironmentStaleLockMs;
    if (isStale) {
      await rm(lockPath, { force: true });
    } else {
      await delay(checkEnvironmentLockPollMs);
    }
  }
}

/**
 * Creates the lock file, unless it exists.
 *
 * @param lockPath - the lock file.
 * @returns `true` when this call created it, `false` when another holder has it.
 * @throws the file system's error for anything but an existing file.
 */
async function tryCreateLock(lockPath: string): Promise<boolean> {
  try {
    const handle = await open(lockPath, 'wx');
    await handle.close();
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      return false;
    }
    throw error;
  }
}
