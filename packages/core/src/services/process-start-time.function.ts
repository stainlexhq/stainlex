import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';

/** How long the platform's process listing may take before the start time counts as unreadable. */
const startTimeLookupTimeoutMs = 10_000;

/** The Linux clock tick `/proc/<pid>/stat` counts a start time in (`sysconf(_SC_CLK_TCK)`, 100 on every common build). */
const linuxTickMs = 10;

/** The whole environment `ps` runs in: its `lstart` text depends on the locale and the time zone otherwise. */
const psEnvironment = { LC_ALL: 'C', TZ: 'UTC' };

/** `Mon Dec 23 10:00:00 2026`, the fixed form of `ps -o lstart=` under `LC_ALL=C` (the day is space-padded). */
const psStartTimePattern = /^\w{3} (\w{3}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/u;

/**
 * Tells when this process started, without asking the operating system, so taking a free lock spawns nothing.
 *
 * @returns the start in milliseconds since the epoch, from the wall clock and the process's uptime. It differs a
 *   little from what the operating system reports for the same process, so {@link readProcessStartTime}'s values are
 *   compared with it within `checkEnvironmentStartTimeToleranceMs`.
 */
export function readOwnProcessStart(): number {
  return Math.round(Date.now() - process.uptime() * 1000);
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
 * Asks the operating system when another process started, so a PID that a different process reused can be told
 * from the process that wrote a lock (M18 task 1358, F3).
 *
 * @param pid - the process's ID.
 * @returns the start in milliseconds since the epoch, to the second or better: `/proc` start ticks plus the boot
 *   time on Linux, `ps`'s `lstart` on macOS, PowerShell's `StartTime` on Windows; `null` when the process is gone,
 *   the platform is another, or the lookup fails.
 */
export async function readProcessStartTime(pid: number): Promise<number | null> {
  try {
    if (process.platform === 'linux') {
      return await readLinuxStartTime(pid);
    }
    if (process.platform === 'darwin') {
      const text = await runLookup('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], psEnvironment);
      return parsePsStartTime(text ?? '');
    }
    if (process.platform === 'win32') {
      const milliseconds = await runLookup('powershell', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `([DateTimeOffset](Get-Process -Id ${String(pid)}).StartTime).ToUnixTimeMilliseconds()`,
      ]);
      return milliseconds === null ? null : Number(milliseconds);
    }
    return null;
  } catch {
    return null;
  }
}

/** Field 22 of `/proc/<pid>/stat` (counted after the command name, which may hold spaces) on top of `btime`. */
async function readLinuxStartTime(pid: number): Promise<number | null> {
  const stat = await readFile(`/proc/${String(pid)}/stat`, 'utf8');
  const startTicks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
  const bootSeconds = /^btime (\d+)$/mu.exec(await readFile('/proc/stat', 'utf8'))?.[1];
  return Number.isNaN(startTicks) || bootSeconds === undefined
    ? null
    : Number(bootSeconds) * 1000 + startTicks * linuxTickMs;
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
          reject(error instanceof Error ? error : new Error(String(error)));
          return;
        }
        const text = stdout.trim();
        resolve(text === '' ? null : text);
      },
    );
  });
}
