import { type ChildProcess, spawn } from 'node:child_process';
import { join } from 'node:path';

import { EnvService } from '@stainlex/core';

import { repositoryRoot } from './e2e-support.js';
import type { IHold } from './f50-s3-store.ts';

/** The command line as a user gets it: the build output under plain Node. */
export const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');

/** What Node, a shell and Windows need. Nothing else of this machine reaches a command, and no key or setting of a host does. */
const passedOn = ['PATH', 'PATHEXT', 'SYSTEMROOT', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR'];

/** Where a process runs, and what it knows. */
export interface IProcessPlace {
  /** Its folder, which is also its home, so that it finds no AWS profile of this machine. */
  folder: string;
  /** The variables that are set beside those of any computer. */
  environment: Readonly<Record<string, string>>;
}

/** How a process ended. */
export interface IProcessEnd {
  exitCode: number | null;
  /** The signal that ended it; `null` when it ended by itself. */
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/** @returns the environment of a fresh computer, with some variables set. */
export function describeEnvironment({
  environment,
  folder,
}: IProcessPlace): Record<string, string> {
  // Windows takes a name in any case, and gives `Path`.
  const own = Object.entries(new EnvService().resolveProcessEnvironment())
    .map(([name, value]) => [name.toUpperCase(), value])
    .filter(
      (one): one is [string, string] => passedOn.includes(one[0] ?? '') && one[1] !== undefined,
    );
  return { ...Object.fromEntries(own), HOME: folder, USERPROFILE: folder, ...environment };
}

/** A process of a test, which a test can kill at any point (F50, task 1743). */
export class TestProcess {
  /** Resolves when it has ended and all it wrote is read. */
  readonly ended: Promise<IProcessEnd>;
  /** What it has written to its output so far. */
  stdout = '';
  /** What it has written to its error output so far. */
  stderr = '';
  private readonly child: ChildProcess;

  /**
   * @param command - the program.
   * @param args - its arguments.
   * @param place - where it runs.
   */
  constructor(command: string, args: readonly string[], place: IProcessPlace) {
    const child = spawn(command, args, {
      cwd: place.folder,
      env: describeEnvironment(place),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child.stdout.setEncoding('utf8').on('data', (text: string) => (this.stdout += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (this.stderr += text));
    this.child = child;
    this.ended = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (exitCode, signal) => {
        resolve({ exitCode, signal, stdout: this.stdout, stderr: this.stderr });
      });
    });
  }

  /** Starts `stainlex status …`. */
  static startStatus(args: readonly string[], place: IProcessPlace): TestProcess {
    return new TestProcess(process.execPath, [cliPath, 'status', ...args], place);
  }

  /** Waits until it makes a call that a test holds back. @throws Error when it ends without it. */
  async reach(hold: IHold): Promise<void> {
    await Promise.race([hold.arrived, this.failWhenEnded('the held call')]);
  }

  /** Waits for the JSON document it prints once it is at work. @throws Error when it ends without one. */
  async readDocument<T>(): Promise<T> {
    const document = new Promise<T>((resolve) => {
      const look = (): void => {
        // The document ends with a brace on a line of its own.
        if (this.stdout.endsWith('\n}\n')) resolve(JSON.parse(this.stdout) as T);
      };
      this.child.stdout?.on('data', look);
      look();
    });
    return Promise.race([document, this.failWhenEnded('its document')]);
  }

  /** Kills it as a power cut does: it gets no chance to finish anything. */
  async kill(): Promise<IProcessEnd> {
    this.child.kill('SIGKILL');
    return this.ended;
  }

  private async failWhenEnded(missing: string): Promise<never> {
    const { exitCode, stderr, stdout } = await this.ended;
    throw new Error(`It ended with ${String(exitCode)} before ${missing}: ${stdout}${stderr}`);
  }
}
