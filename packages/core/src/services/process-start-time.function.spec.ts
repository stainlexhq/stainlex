import { spawn } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { checkEnvironmentStartTimeToleranceMs } from '../constants/python-check-environment.constant.js';
import {
  parsePsStartTime,
  readOwnProcessStart,
  readProcessStartTime,
} from './process-start-time.function.js';

describe('process start times (M18 task 1358, F3)', () => {
  it("reads this process's own start from the clock and uptime, within the tolerance of the operating system's", async () => {
    const own = readOwnProcessStart();
    const reported = await readProcessStartTime(process.pid);

    expect(reported).not.toBeNull();
    expect(Math.abs(own - (reported ?? 0))).toBeLessThanOrEqual(
      checkEnvironmentStartTimeToleranceMs,
    );
  });

  it('reads another live process as started when it was spawned', async () => {
    const before = Date.now();
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => undefined, 20000)']);
    try {
      const start = await readProcessStartTime(child.pid ?? 0);

      expect(start).not.toBeNull();
      expect(start ?? 0).toBeGreaterThan(before - checkEnvironmentStartTimeToleranceMs);
      expect(start ?? 0).toBeLessThan(Date.now() + checkEnvironmentStartTimeToleranceMs);
    } finally {
      child.kill();
    }
  });

  it('reads nothing for a process that is gone', async () => {
    const child = spawn(process.execPath, ['-e', '0']);
    await new Promise((resolve) => child.on('exit', resolve));

    expect(await readProcessStartTime(child.pid ?? 0)).toBeNull();
  });

  it.each([
    ['Wed Dec 23 10:00:00 2026', Date.UTC(2026, 11, 23, 10, 0, 0)],
    ['Tue Dec  1 09:05:03 2026\n', Date.UTC(2026, 11, 1, 9, 5, 3)],
    ['Sat Jan 31 23:59:59 2026', Date.UTC(2026, 0, 31, 23, 59, 59)],
  ])('parses the fixed ps form %j', (text, expected) => {
    expect(parsePsStartTime(text)).toBe(expected);
  });

  it.each(['', 'Mi Dez 23 10:00:00 2026', '23.12.2026 10:00:00', 'Wed Dec 23 10:00 2026'])(
    'parses %j as no start time',
    (text) => {
      expect(parsePsStartTime(text)).toBeNull();
    },
  );
});
