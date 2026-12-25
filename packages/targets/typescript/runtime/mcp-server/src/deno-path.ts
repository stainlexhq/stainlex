import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, dirname, isAbsolute, join } from 'node:path';

import { minimumDenoVersion } from './code-settings';

/** Says that code cannot be run for want of a Deno, and how to get one. */
export class DenoError extends Error {}

/** What the search for Deno looks at, so that a test can give its own. */
export interface DenoSearch {
  environment: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  /** Gives the program of the optional `deno` package, or nothing when it is not installed for this machine. */
  findInstalled: () => string | undefined;
}

const defaultSearch: DenoSearch = {
  environment: process.env,
  platform: process.platform,
  findInstalled: findInstalledDeno,
};

const howToGetDeno =
  `Install this server without leaving out its optional dependencies, so that it brings Deno along, or install Deno ${minimumDenoVersion} or later from https://docs.deno.com/runtime/getting_started/installation/ and restart the server. ` +
  'If Deno is installed already, set DENO_PATH to the full path of its program in the environment of this server.';

/**
 * Finds the Deno that runs submitted code: the one `DENO_PATH` names, the one installed with this package, or the first
 * on `PATH`.
 *
 * @throws DenoError when there is none, or when `DENO_PATH` names no program. A wrong `DENO_PATH` is never passed over:
 *   whoever set it meant that one.
 */
export function findDeno({ environment, platform, findInstalled }: DenoSearch = defaultSearch): string {
  const configured = environment['DENO_PATH']?.trim() ?? '';
  if (configured !== '') {
    if (!isAbsolute(configured) || !isFile(configured) || /\.(?:cmd|bat|ps1)$/i.test(configured)) {
      throw new DenoError(
        `DENO_PATH is "${configured}", which is not the full path of the Deno program itself. Correct it where the server is configured, or remove it, then restart the server.`,
      );
    }
    return configured;
  }
  const found = findInstalled() ?? findOnPath(environment, platform);
  if (found === undefined) {
    throw new DenoError(`Running code needs Deno, which was not found. ${howToGetDeno}`);
  }
  return found;
}

/** The programs already checked. One that is replaced while the server runs is not checked again. */
const checkedPrograms = new Map<string, Promise<void>>();

/**
 * Refuses a Deno older than the sandbox is tested with. An older one may lack a flag that shuts the sandbox.
 *
 * @throws DenoError when the program is too old, or does not start.
 */
export function checkDenoVersion(
  path: string,
  readVersion: (path: string) => Promise<string> = readDenoVersion,
): Promise<void> {
  const known = checkedPrograms.get(path);
  if (known !== undefined) {
    return known;
  }
  const check = readVersion(path).then(
    (output) => {
      const version = /^deno (\d+)\.(\d+)\S*/.exec(output);
      const [minimumMajor = 0, minimumMinor = 0] = minimumDenoVersion.split('.').map(Number);
      const [major, minor] = [Number(version?.[1]), Number(version?.[2])];
      if (!(major > minimumMajor || (major === minimumMajor && minor >= minimumMinor))) {
        throw new DenoError(
          `The Deno at ${path} is ${version?.[0].slice('deno '.length) ?? 'of an unknown version'}, and running code needs ${minimumDenoVersion} or later. ${howToGetDeno}`,
        );
      }
    },
    () => {
      throw new DenoError(`The Deno at ${path} does not start. ${howToGetDeno}`);
    },
  );
  checkedPrograms.set(path, check);
  // A program that failed is looked at again on the next call, as it may have been repaired.
  check.catch(() => checkedPrograms.delete(path));
  return check;
}

function readDenoVersion(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      path,
      ['--version'],
      { timeout: 30_000, windowsHide: true, env: pickSystemVariables(process.env) },
      (error, stdout) => {
        if (error === null) {
          resolve(stdout);
        } else {
          reject(error);
        }
      },
    );
  });
}

/** The variables of this process that Deno itself needs to start. None of them can hold a credential. */
export function pickSystemVariables(environment: NodeJS.ProcessEnv): Record<string, string> {
  const names = new Set(['SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE']);
  return Object.fromEntries(
    Object.entries(environment).flatMap(([name, value]) =>
      value !== undefined && names.has(name.toUpperCase()) ? [[name, value]] : [],
    ),
  );
}

/** Finds the program in the package that the `deno` package installs for this machine. */
function findInstalledDeno(): string | undefined {
  const machine = `${process.platform}-${process.arch}${process.platform === 'linux' ? '-glibc' : ''}`;
  try {
    // From the `deno` package, because some package managers let only that one see the package of the machine.
    const requireFromDeno = createRequire(require.resolve('deno/package.json'));
    const directory = dirname(requireFromDeno.resolve(`@deno/${machine}/package.json`));
    const path = join(directory, process.platform === 'win32' ? 'deno.exe' : 'deno');
    return isFile(path) ? path : undefined;
  } catch {
    return undefined;
  }
}

/** Finds the program on `PATH`. A relative entry is passed over: it could name a program in the folder being worked on. */
function findOnPath(environment: NodeJS.ProcessEnv, platform: NodeJS.Platform): string | undefined {
  const path = Object.entries(environment).find(([name]) => name.toUpperCase() === 'PATH')?.[1] ?? '';
  return path
    .split(delimiter)
    .map((folder) => folder.replace(/^"(.*)"$/, '$1'))
    .filter(isAbsolute)
    .map((folder) => join(folder, platform === 'win32' ? 'deno.exe' : 'deno'))
    .find(isFile);
}

function isFile(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}
