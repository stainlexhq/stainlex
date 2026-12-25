import { readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { IRunReportStore } from '../ports/run-report-store.port.js';
import { writeFileAtomically } from './atomic-file-write.function.js';
import { isRunReportName } from './run-report-name.function.js';

/**
 * Keeps the HTML run reports as files (F48, M16 design §10): the CLI's `--report-file` and the daemon's
 * `<state dir>/reports/`.
 *
 * @remarks
 * A report is streamed to `<path>.tmp`, then renamed, so a crash or a failed write never leaves half a report for CI
 * to upload. Pruning keeps the newest run reports by name and never touches another file.
 */
export class FileRunReportStore implements IRunReportStore {
  /**
   * @param startDirectory - what a relative path is resolved against; the process's directory by default.
   */
  constructor(private readonly startDirectory = '.') {}

  /**
   * Writes one report, replacing the file whole.
   *
   * @param path - the report file; its directory is created when missing.
   * @param chunks - the report's text, in order.
   * @returns once the file is in place; rejects when it cannot be written, after removing the temporary file.
   */
  async write(path: string, chunks: Iterable<string>): Promise<void> {
    await writeFileAtomically(resolve(this.startDirectory, path), chunks);
  }

  /**
   * Deletes all but the newest `kept` run report files of a directory; other files are left alone.
   *
   * @param directory - the directory of the reports.
   * @param kept - how many of the newest to keep.
   */
  async prune(directory: string, kept: number): Promise<void> {
    const root = resolve(this.startDirectory, directory);
    const reportNames = (await readdir(root)).filter(isRunReportName).sort();
    await Promise.all(
      reportNames
        .slice(0, Math.max(0, reportNames.length - kept))
        .map((name) => rm(join(root, name), { force: true })),
    );
  }
}
