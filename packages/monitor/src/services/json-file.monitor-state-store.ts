import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import type { IMonitorStateRead } from '../interfaces/i-monitor-state-read.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IMonitorStateStore } from '../ports/monitor-state-store.port.js';
import type { ISchemaValidatorSource } from '../ports/schema-validator-source.port.js';
import { writeFileAtomically } from './atomic-file-write.function.js';
import {
  emptyMonitorState,
  parseMonitorStateText,
  toMonitorStateText,
} from './monitor-state-text.function.js';

/**
 * Keeps the monitor's state in one JSON file (F48, design §7, appendix C.1): LF, two-space indent, checks sorted
 * by name, written to `<file>.tmp` and renamed so a crash never leaves half a file.
 *
 * @remarks
 * A file has no revision: `read` gives `null` and `write` ignores the one passed. A failed write rejects with the
 * file system's error, as it threw before M16, so the CLI and the daemon behave as they did.
 */
export class JsonFileMonitorStateStore implements IMonitorStateStore {
  /**
   * @param validators - gives the state's validator.
   * @param startDirectory - what a relative path is resolved against; the process's directory by default.
   */
  constructor(
    private readonly validators: ISchemaValidatorSource,
    private readonly startDirectory = '.',
  ) {}

  /**
   * Reads the state.
   *
   * @param path - the state file.
   * @returns the state; empty with no problem when the file is missing (lost state is never an error), and empty
   *   with the problem when it cannot be read, parsed or validated. The problem names the cause, never the content.
   */
  async read(path: string): Promise<IMonitorStateRead> {
    let text: string;
    try {
      text = await readFile(resolve(this.startDirectory, path), 'utf8');
    } catch (error) {
      const isMissing = error instanceof Error && 'code' in error && error.code === 'ENOENT';
      const reason = error instanceof Error ? error.message : 'it cannot be read';
      return { state: emptyMonitorState(), problem: isMissing ? null : reason, revision: null };
    }
    return parseMonitorStateText(text, this.validators.state());
  }

  /**
   * Writes the state, replacing the file whole.
   *
   * @param path - the state file; its directory is created when missing.
   * @param state - the state to keep.
   * @param _revision - ignored: a file has no revision.
   * @returns written, once the file is in place; rejects with the file system's error when it cannot be written.
   */
  async write(
    path: string,
    state: IMonitorState,
    _revision: string | null,
  ): Promise<IMonitorStateWriteOutcome> {
    await writeFileAtomically(resolve(this.startDirectory, path), [toMonitorStateText(state)]);
    return { isWritten: true, problem: null, isConflict: false };
  }
}
