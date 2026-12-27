import childProcess, { type SpawnOptions } from 'node:child_process';
import { basename } from 'node:path';

/**
 * Loaded into the generated server before its own code (`node --require`): writes a line to stderr for each program
 * the server starts, so that a scenario can tell a call that ran code from one that was refused before
 * (`expect.logs`).
 */
const { spawn } = childProcess;

Object.assign(childProcess, {
  spawn: (command: string, args: readonly string[], options: SpawnOptions) => {
    console.error(`conformance: the server started ${basename(command, '.exe')}`);
    return spawn(command, args, options);
  },
});
