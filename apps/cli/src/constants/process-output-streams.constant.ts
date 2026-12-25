import type { IOutputStreams } from '../interfaces/i-output-streams.js';

/**
 * The process's own stdout and stderr, as the reporter's {@link IOutputStreams}: what `main.ts` and the CLI
 * reference generator hand the reporter (M11 task 841).
 *
 * @remarks
 * Declared once, here, so the process streams are named in one file besides the reporter's own; ESLint exempts this
 * file from the ban on `process.stdout` and `process.stderr` for that reason. A nested run never uses it: it buffers.
 */
export const processOutputStreams: IOutputStreams = {
  writeOut: (text) => {
    process.stdout.write(text);
  },
  writeErr: (text) => {
    process.stderr.write(text);
  },
};
