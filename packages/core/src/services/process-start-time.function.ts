import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';

import type { IProcessReading } from '../interfaces/i-process-reading.js';

/** How long the platform's process listing may take before the start time counts as unreadable. */
const startTimeLookupTimeoutMs = 10_000;

/** Where Linux names this boot, so start ticks of two boots are never compared. */
const linuxBootIdPath = '/proc/sys/kernel/random/boot_id';

/** This process's own Linux identity, read once: it never changes. */
let ownProcessTicks: Promise<string | null> | null = null;

/**
 * This process's own start, taken once as the module loads, while the uptime is still small: macOS's uptime stops
 * while the machine sleeps and the wall clock can be stepped, so a start recomputed later would drift from the one
 * the operating system keeps, and a waiter would take a live owner's lock over.
 */
const ownProcessStart = Math.round(Date.now() - process.uptime() * 1000);

/** 100-nanosecond intervals per millisecond, the unit of a Windows file time. */
const fileTimeTicksPerMs = 10_000n;

/** The Windows file time epoch, 1601-01-01 UTC, in milliseconds before the Unix epoch. */
const fileTimeEpochOffsetMs = 11_644_473_600_000n;

/** A Windows file time: an unsigned count of 100-nanosecond intervals. */
const fileTimePattern = /^\d+$/u;

/** The whole environment `ps` runs in: its `lstart` text depends on the locale and the time zone otherwise. */
const psEnvironment = { LC_ALL: 'C', TZ: 'UTC' };

/** `Mon Dec 23 10:00:00 2026`, the fixed form of `ps -o lstart=` under `LC_ALL=C` (the day is space-padded). */
const psStartTimePattern = /^\w{3} (\w{3}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/u;

/**
 * Tells when this process started, without asking the operating system, so taking a free lock spawns nothing.
 *
 * @returns the start in milliseconds since the epoch, from the wall clock and the process's uptime as the module
 *   loaded, the same value for the process's whole life, whatever sleep or clock step comes after. It differs a
 *   little from what the operating system reports for the same process, so {@link readProcessStartTime}'s values are
 *   compared with it within `checkEnvironmentStartTimeToleranceMs`.
 */
export function readOwnProcessStart(): number {
  return ownProcessStart;
}

/**
 * Parses the fixed `lstart` text `ps` prints under `LC_ALL=C` and `TZ=UTC`.
 *
 * @param text - the text, e.g. `Wed Dec 23 10:00:00 2026`.
 * @returns the start in milliseconds since the epoch, or `null` when the text is not in that form.
 */
export function parsePsStartTime(text: string): number | null {
  const match = psStartTimePattern.exec(text.trim());
  const parsed =
    match === null
      ? Number.NaN
      : Date.parse(`${match[2]} ${match[1]} ${match[6]} ${match[3]}:${match[4]}:${match[5]} GMT`);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * Parses the Windows file time PowerShell prints for `StartTime.ToFileTimeUtc()`: UTC, so a start in the repeated
 * autumn daylight-saving hour is not an hour off.
 *
 * @param text - the text, e.g. `134105256000000000`.
 * @returns the start in milliseconds since the epoch, or `null` when the text is not a file time.
 */
export function parseWindowsFileTime(text: string): number | null {
  const trimmed = text.trim();
  return fileTimePattern.test(trimmed)
    ? Number(BigInt(trimmed) / fileTimeTicksPerMs - fileTimeEpochOffsetMs)
    : null;
}

/**
 * Asks the operating system when another process started, so a PID that a different process reused can be told
 * from the process that wrote a lock (M18 task 1358, F3).
 *
 * @param pid - the process's ID.
 * @returns the start in milliseconds since the epoch, to the second or better: `ps`'s `lstart` on macOS, PowerShell's
 *   `StartTime` on Windows; `null` when the process is gone, on Linux (see {@link readProcessReading}), on another
 *   platform, or when the lookup fails.
 */
export async function readProcessStartTime(pid: number): Promise<number | null> {
  try {
    if (process.platform === 'darwin') {
      const text = await runLookup('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], psEnvironment);
      return parsePsStartTime(text ?? '');
    }
    if (process.platform === 'win32') {
      const fileTime = await runLookup('powershell', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(Get-Process -Id ${String(pid)}).StartTime.ToFileTimeUtc()`,
      ]);
      return parseWindowsFileTime(fileTime ?? '');
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Reads the `starttime` field (22) of a `/proc/<pid>/stat` text, in the kernel's own clock ticks.
 *
 * @param stat - the file's text; the command name in it may hold spaces and parentheses, so the fields are counted
 *   after its last `)`.
 * @returns the ticks as text, or `null` when the text has no such field.
 */
export function parseLinuxStartTicks(stat: string): string | null {
  const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  return ticks !== undefined && /^\d+$/u.test(ticks) ? ticks : null;
}

/**
 * Reads a Linux process's identity: this boot's ID and its start ticks, compared exactly, with no tick-rate
 * conversion.
 *
 * @param pid - the process's ID, or `self`.
 * @returns `<boot id>:<ticks>`, or `null` when the process is gone or `/proc` cannot be read.
 */
async function readLinuxTicks(pid: number | 'self'): Promise<string | null> {
  try {
    const ticks = parseLinuxStartTicks(await readFile(`/proc/${String(pid)}/stat`, 'utf8'));
    const bootId = (await readFile(linuxBootIdPath, 'utf8')).trim();
    return ticks === null || bootId === '' ? null : `${bootId}:${ticks}`;
  } catch {
    return null;
  }
}

/**
 * Reads this process's own Linux identity from `/proc/self/stat` (a file read, no spawn).
 *
 * @returns `<boot id>:<ticks>`; `null` off Linux or when `/proc` cannot be read.
 */
export function readOwnProcessTicks(): Promise<string | null> {
  ownProcessTicks ??= process.platform === 'linux' ? readLinuxTicks('self') : Promise.resolve(null);
  return ownProcessTicks;
}

/**
 * Reads what identifies another process now: its exact Linux identity on Linux, else its start time.
 *
 * @param pid - the process's ID.
 * @returns the reading; each field is `null` where the platform does not give it or it cannot be read.
 */
export async function readProcessReading(pid: number): Promise<IProcessReading> {
  if (process.platform === 'linux') {
    return { startTimeMs: null, ticks: await readLinuxTicks(pid) };
  }
  return { startTimeMs: await readProcessStartTime(pid), ticks: null };
}

/** Runs a lookup command and returns its trimmed output, `null` when it printed nothing. */
function runLookup(
  command: string,
  args: readonly string[],
  environment?: Readonly<Record<string, string>>,
): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      {
        timeout: startTimeLookupTimeoutMs,
        windowsHide: true,
        env: environment,
      },
      (error, stdout) => {
        if (error !== null) {
          reject(error instanceof Error ? error : new Error('the start time lookup failed'));
          return;
        }
        const text = stdout.trim();
        resolve(text === '' ? null : text);
      },
    );
  });
}
