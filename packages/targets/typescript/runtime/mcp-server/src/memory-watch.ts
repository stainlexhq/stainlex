import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { pickSystemVariables } from './deno-path';

/** How long the watch waits between two readings. What a process takes in that time is seen only afterwards. */
const pauseMilliseconds = 250;

/** What is told of the memory of a process. */
export interface MemoryListener {
  /** Told each reading, in megabytes. */
  onReading: (megabytes: number) => void;
  /** Told once when there are no more readings: the process has ended, or the system does not give its memory. */
  onEnd: () => void;
}

/** Ends a watch. Nothing is told after it. */
export type StopWatch = () => void;

/**
 * Watches the memory of a whole process from outside, with all its heaps, buffers and threads.
 *
 * No system that Node runs on offers it a limit for another process, so this reads what the system says of it: on Linux
 * in `/proc`, which also works in a container that has no other programs, on Windows through PowerShell, and elsewhere
 * through `ps`. The last two are one program that runs as long as the process does, and ends with it.
 *
 * @param pid the process.
 * @param platform the system. A test can name another that has the same program.
 */
export function watchMemory(
  pid: number,
  { onReading, onEnd }: MemoryListener,
  platform: NodeJS.Platform = process.platform,
): StopWatch {
  let isOver = false;
  const listener: MemoryListener = {
    onReading: (megabytes) => {
      if (!isOver) {
        onReading(megabytes);
      }
    },
    onEnd: () => {
      if (!isOver) {
        isOver = true;
        onEnd();
      }
    },
  };
  const stop = platform === 'linux' ? watchProcFile(pid, listener) : watchProgram(pid, listener, platform);
  return () => {
    isOver = true;
    stop();
  };
}

/** Reads the memory of a process on Linux: what it has in memory, and what was moved out to the disk. */
function watchProcFile(pid: number, { onReading, onEnd }: MemoryListener): StopWatch {
  let timer: NodeJS.Timeout | undefined;
  let isStopped = false;
  const read = async (): Promise<void> => {
    const status = await readFile(`/proc/${pid}/status`, 'utf8');
    const kilobytes = [...status.matchAll(/^Vm(?:RSS|Swap):\s+(\d+) kB$/gm)].map(([, size]) => Number(size));
    if (kilobytes.length === 0) {
      // It has ended, and only its entry is left.
      onEnd();
      return;
    }
    onReading(kilobytes.reduce((sum, size) => sum + size, 0) / 1024);
    if (!isStopped) {
      timer = setTimeout(readNext, pauseMilliseconds);
    }
  };
  const readNext = (): void => {
    read().catch(onEnd);
  };
  readNext();
  return () => {
    isStopped = true;
    clearTimeout(timer);
  };
}

/** Starts a program that writes the memory of a process on a line, again and again, until the process has ended. */
function watchProgram(
  pid: number,
  { onReading, onEnd }: MemoryListener,
  platform: NodeJS.Platform,
): StopWatch {
  const pauseSeconds = pauseMilliseconds / 1000;
  const [program, args]: [string, string[]] =
    platform === 'win32' ?
      [
        join(
          process.env['SystemRoot'] ?? 'C:\\Windows',
          'System32',
          'WindowsPowerShell',
          'v1.0',
          'powershell.exe',
        ),
        [
          '-NoLogo',
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          // The private memory, as Windows can take the rest from a process, or move it to the disk, at any time.
          `$ErrorActionPreference = 'Stop'; while ($true) { (Get-Process -Id ${pid}).PrivateMemorySize64 / 1KB; Start-Sleep -Milliseconds ${pauseMilliseconds} }`,
        ],
      ]
    : ['/bin/sh', ['-c', `while ps -o rss= -p ${pid}; do sleep ${pauseSeconds}; done`]];
  const child = spawn(program, args, {
    env: platform === 'win32' ? pickSystemVariables(process.env) : { PATH: '/bin:/usr/bin' },
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  let text = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    const lines = (text + chunk).split('\n');
    text = lines.pop() ?? '';
    for (const line of lines) {
      if (/^\s*\d+\s*$/.test(line)) {
        onReading(Number(line) / 1024);
      }
    }
  });
  child.once('error', onEnd);
  child.once('close', onEnd);
  return () => {
    child.kill();
  };
}
