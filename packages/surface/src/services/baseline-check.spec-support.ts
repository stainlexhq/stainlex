import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { env } from 'node:process';

import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  type IProcessRunner,
  type IToolchain,
  ToolchainKind,
  UnresolvableToolchainException,
} from '@stainlex/writer-kit';

/** The tool a toolchain kind runs on; `nodePackage` runs on this process's own Node. */
const executableByKind: Readonly<
  Record<Exclude<ToolchainKind, ToolchainKind.builtBinary>, string>
> = {
  nodePackage: process.execPath,
  python: 'python',
  uv: 'uv',
  go: env.STAINLEX_TOOLCHAIN_GO ?? 'go',
  deno: 'deno',
  npm: 'npm',
  pnpm: 'pnpm',
  yarn: 'yarn',
  bash: 'bash',
  pyright: 'pyright',
};

/**
 * Resolves each toolchain to the program a developer machine has, by name or `process.execPath`; a
 * `builtBinary` command names no toolchain.
 */
export const machineToolchain: IToolchain = {
  resolve: (kind) => {
    // A built binary is its own command and is never resolved (ON-11).
    if (kind === ToolchainKind.builtBinary) {
      throw new UnresolvableToolchainException(kind);
    }
    return executableByKind[kind];
  },
};

/**
 * The environment of a spec's child: this process's own without anything git's hooks exported, so a
 * `GIT_DIR` set by the pre-push `pnpm check` never points a spec's git at stainlex's repository.
 *
 * @returns the variables.
 */
function buildChildEnvironment(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).flatMap(([name, value]) =>
      value === undefined || name.startsWith('GIT_') ? [] : [[name, value]],
    ),
  );
}

/**
 * Runs each request with `spawnSync` and records it, standing in for core's `ChildProcessService`,
 * which a package below the composition root cannot import.
 */
export class RecordingProcessRunner implements IProcessRunner {
  readonly requests: IChildProcessRequest[] = [];

  /**
   * @param startError - when set, every request except git's starts nothing and reports this as its `spawnError`.
   */
  constructor(private readonly startError: string | null = null) {}

  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    if (this.startError !== null && request.command !== 'git') {
      return Promise.resolve(this.buildOutcome(null, '', this.startError));
    }
    const child = spawnSync(request.command, request.args, {
      cwd: request.cwd,
      env: { ...buildChildEnvironment(), ...request.environment },
      encoding: 'utf8',
    });
    return Promise.resolve(
      this.buildOutcome(child.status, child.stdout + child.stderr, child.error?.message ?? null),
    );
  }

  /**
   * Builds an outcome the way a finished child reports one.
   *
   * @param exitCode - the exit code, or `null` when it never started.
   * @param output - stdout and stderr together.
   * @param spawnError - why it could not start, or `null`.
   * @returns the outcome.
   */
  private buildOutcome(
    exitCode: number | null,
    output: string,
    spawnError: string | null,
  ): IChildProcessOutcome {
    return {
      exitCode,
      signal: null,
      timedOut: false,
      spawnError,
      stdout: output,
      stderr: '',
      output,
      outputHead: output,
      outputChars: output.length,
      isOutputCut: false,
    };
  }
}

/**
 * Writes files below a directory.
 *
 * @param directory - the directory.
 * @param files - each file's path below it and its text.
 */
export function writeTextFiles(directory: string, files: Readonly<Record<string, string>>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  }
}

/**
 * Makes a repository with one commit on `main` holding the files.
 *
 * @param directory - the repository's directory, created by the caller.
 * @param files - each tracked file's path and text.
 */
export function commitBaseline(directory: string, files: Readonly<Record<string, string>>): void {
  writeTextFiles(directory, files);
  const identity = ['-c', 'user.name=Spec', '-c', 'user.email=spec@example.com'];
  for (const gitArguments of [
    ['init', '-b', 'main'],
    ['add', '.'],
    [...identity, 'commit', '-m', 'baseline'],
  ]) {
    spawnSync('git', gitArguments, { cwd: directory, env: buildChildEnvironment() });
  }
}
