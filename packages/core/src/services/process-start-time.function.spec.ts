import { spawn } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { readProcessStartTime } from './process-start-time.function.js';

describe('readProcessStartTime (M18 task 1358, F3)', () => {
  it('reads one start time for this process, the same on every call', async () => {
    const first = await readProcessStartTime(process.pid);
    const second = await readProcessStartTime(process.pid);

    expect(first).not.toBeNull();
    expect(second).toBe(first);
  });

  it('reads another live process, different from this one', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => undefined, 20000)']);
    try {
      const childStart = await readProcessStartTime(child.pid ?? 0);

      expect(childStart).not.toBeNull();
      expect(childStart).not.toBe(await readProcessStartTime(process.pid));
    } finally {
      child.kill();
    }
  });

  it('reads nothing for a process that is gone', async () => {
    const child = spawn(process.execPath, ['-e', '0']);
    await new Promise((resolve) => child.on('exit', resolve));

    expect(await readProcessStartTime(child.pid ?? 0)).toBeNull();
  });
});
