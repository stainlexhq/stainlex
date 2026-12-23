import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';

/** How long the platform's process listing may take before the start time counts as unreadable. */
const startTimeLookupTimeoutMs = 10_000;

/** This process's own start time, read once: it never changes. */
let ownStartTime: Promise<string | null> | null = null;

/**
 * Reads when a process started, as the platform reports it, so a PID that another process reused can be told from
 * the process that wrote a lock (M18 task 1358, F3).
 *
 * @param pid - the process's ID.
 * @returns an opaque text that is equal for one process on every call: the `starttime` of `/proc/<pid>/stat` on
 *   Linux, `ps`'s `lstart` on macOS, the creation time in file-time ticks from PowerShell on Windows; `null` when the
 *   process is gone, the platform is another, or the lookup fails.
 */
export function readProcessStartTime(pid: number): Promise<string | null> {
  if (pid !== process.pid) {
    return lookUpStartTime(pid);
  }
  ownStartTime ??= lookUpStartTime(pid);
  return ownStartTime;
}

/** Looks the start time up on this platform. */
async function lookUpStartTime(pid: number): Promise<string | null> {
  try {
    switch (process.platform) {
      case 'linux':
        return await readLinuxStartTime(pid);
      case 'darwin':
        return await runLookup('ps', ['-o', 'lstart=', '-p', String(pid)]);
      case 'win32':
        return await runLookup('powershell', [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `(Get-Process -Id ${String(pid)}).StartTime.ToFileTimeUtc()`,
        ]);
      default:
        return null;
    }
  } catch {
    return null;
  }
}

/** Field 22 of `/proc/<pid>/stat`, counted after the command name, which may hold spaces and parentheses. */
async function readLinuxStartTime(pid: number): Promise<string | null> {
  const stat = await readFile(`/proc/${String(pid)}/stat`, 'utf8');
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
  const startTicks = fields[19];
  return startTicks === undefined || startTicks === '' ? null : startTicks;
}

/** Runs a lookup command and returns its trimmed output, `null` when it printed nothing. */
function runLookup(command: string, args: readonly string[]): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      { timeout: startTimeLookupTimeoutMs, windowsHide: true },
      (error, stdout) => {
        if (error !== null) {
          reject(error);
          return;
        }
        const text = stdout.trim();
        resolve(text === '' ? null : text);
      },
    );
  });
}
