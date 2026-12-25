import { execFile, type ExecFileOptions } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { EnvService } from '@stainlex/core';

import { planDocsSiteSeed, writeDocsSiteInstallFiles } from '../../tools/seed-docs-site-cache.mjs';

/** The stainlex checkout. */
export const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url));

/** The process environment. */
export const environment = new EnvService().resolveProcessEnvironment();

/**
 * The seeded pnpm store (`pnpm_config_store_dir`), or `undefined` when it is not set. The copy of the environment
 * is case-sensitive, and Windows reports its variable names in any case.
 */
export const storeDirectory = Object.entries(environment).find(
  ([name]) => name.toLowerCase() === 'pnpm_config_store_dir',
)?.[1];

/** Whether the run is CI, where a missing seed fails a docs spec instead of skipping it. */
export const isCi = environment.CI !== undefined;

/**
 * The variables Vitest sets in its own process (`BASE_URL` is `/`). A child build must not inherit them: Astro
 * reads `BASE_URL` before its `base` option, so a site would build under `/` instead of its `base`.
 */
const vitestVariableNames = ['BASE_URL', 'DEV', 'MODE', 'PROD', 'SSR'];

/** The environment a child Astro build runs in: the process's, without Vitest's own variables. */
export const buildEnvironment = Object.fromEntries(
  Object.entries(environment).filter(([name]) => !vitestVariableNames.includes(name)),
);

const execFileAsync = promisify(execFile);

/**
 * Runs a file with arguments and resolves when it exits 0, as `execFile` does. A failure carries the command's
 * output, which `execFile`'s own message leaves out.
 *
 * @param file - the executable.
 * @param args - its arguments.
 * @param options - the working directory, environment and shell.
 * @throws {Error} the command's message followed by its stdout and stderr.
 */
export async function runFile(
  file: string,
  args: readonly string[],
  options: ExecFileOptions,
): Promise<void> {
  try {
    await execFileAsync(file, args, options);
  } catch (error) {
    const output =
      error instanceof Error && 'stdout' in error && 'stderr' in error
        ? `
${String(error.stdout)}
${String(error.stderr)}`
        : '';
    throw new Error(`${error instanceof Error ? error.message : String(error)}${output}`);
  }
}

/**
 * Throws when the seeded store is not set, so a docs spec run in CI fails instead of passing without a build.
 *
 * @returns the seeded store directory.
 * @throws {Error} when `pnpm_config_store_dir` is not set.
 */
export function requireSeededStore(): string {
  if (storeDirectory === undefined) {
    throw new Error(
      'pnpm_config_store_dir is not set: CI must restore the docs site seed (task 1541).',
    );
  }
  return storeDirectory;
}

/**
 * Installs Astro and Starlight into a directory offline from the seeded store, frozen to the committed lockfile.
 *
 * @param siteRoot - the site directory; its `package.json`, workspace file and lockfile are written.
 */
export async function installSeededSite(siteRoot: string): Promise<void> {
  const plan = planDocsSiteSeed(repositoryRoot, siteRoot);
  writeDocsSiteInstallFiles(plan);
  await runFile('pnpm', [...plan.installCommand.args, '--offline'], {
    cwd: siteRoot,
    env: environment,
    shell: process.platform === 'win32',
  });
}

/**
 * Reads every HTML and JSON file below a directory, as text.
 *
 * @param directory - the directory.
 * @param prefix - the path below it, for the recursion.
 * @returns the files' text keyed by their path relative to `directory`, with `/` separators.
 */
export function readTextTree(directory: string, prefix = ''): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(join(directory, prefix), { withFileTypes: true })) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      readTextTree(directory, relative).forEach((text, path) => files.set(path, text));
    } else if (/\.(html|json)$/u.test(entry.name)) {
      files.set(relative, readFileSync(join(directory, relative), 'utf8'));
    }
  }
  return files;
}
