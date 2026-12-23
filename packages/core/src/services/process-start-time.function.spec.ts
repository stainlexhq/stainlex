import { spawn } from 'node:child_process';

import { describe, expect, it, vi } from 'vitest';

import { checkEnvironmentStartTimeToleranceMs } from '../constants/python-check-environment.constant.js';
import {
  parseLinuxStartTicks,
  parsePsStartTime,
  parseWindowsFileTime,
  readOwnProcessTicks,
  readOwnProcessStart,
  readProcessReading,
  readProcessStartTime,
} from './process-start-time.function.js';

describe('process start times (M18 task 1358, F3)', () => {
  it.skipIf(process.platform === 'linux')(
    "reads this process's own start from the clock and uptime, within the tolerance of the operating system's",
    async () => {
      const own = readOwnProcessStart();
      const reported = await readProcessStartTime(process.pid);

      expect(reported).not.toBeNull();
      expect(Math.abs(own - (reported ?? 0))).toBeLessThanOrEqual(
        checkEnvironmentStartTimeToleranceMs,
      );
    },
  );

  it.skipIf(process.platform === 'linux')(
    'reads another live process as started when it was spawned',
    async () => {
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
    },
  );

  it('keeps its own start once read, however far the wall clock moves after (task 1358, fix round 2)', () => {
    const first = readOwnProcessStart();
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 60 * 60 * 1000);
    try {
      expect(readOwnProcessStart()).toBe(first);
    } finally {
      clock.mockRestore();
    }
  });

  it.each([
    ['134109576000000000', Date.UTC(2025, 11, 23, 10, 0, 0)],
    ['134109576001234567\r\n', Date.UTC(2025, 11, 23, 10, 0, 0) + 123],
    // 2026-10-25 01:30 UTC, which London's clock shows twice as 01:30: the UTC file time is not an hour off.
    ['134373654000000000', Date.UTC(2026, 9, 25, 1, 30, 0)],
  ])('parses the UTC Windows file time %j', (text, expected) => {
    expect(parseWindowsFileTime(text)).toBe(expected);
  });

  it.each(['', '-1', '2026-12-23T10:00:00Z', '1.3e17'])('parses %j as no file time', (text) => {
    expect(parseWindowsFileTime(text)).toBeNull();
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

  it('reads the starttime ticks (field 22) from fixed /proc/<pid>/stat text, whatever the command name holds', () => {
    const fields = '1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 123456 23 24';

    expect(parseLinuxStartTicks(`4242 (node) S ${fields}`)).toBe('123456');
    expect(parseLinuxStartTicks(`4242 (a b) c) S ${fields}`)).toBe('123456');
    expect(parseLinuxStartTicks('4242 (node) S 1 2')).toBeNull();
    expect(parseLinuxStartTicks('')).toBeNull();
  });

  it.runIf(process.platform === 'linux')(
    'on Linux, reads exact ticks for this process, equal from both sources',
    async () => {
      const own = await readOwnProcessTicks();

      expect(own).toMatch(/^[0-9a-f-]+:\d+$/u);
      expect((await readProcessReading(process.pid)).ticks).toBe(own);
    },
  );
});
