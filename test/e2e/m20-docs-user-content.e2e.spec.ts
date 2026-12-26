import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';
import { replaceOnce } from '../support/replace-once.mjs';
import {
  type IDocsProject,
  readSdkJson,
  removeDocsProject,
  runDocsCli,
  stageDocsProject,
  toCliArguments,
  toCliEnvironment,
} from './m20-docs-proof-support.ts';
import { runGit } from './m6-f37-suite-support.js';

/**
 * M20 task 1566: what a user writes in the docs site survives every way stainlex writes it again: `build`, the
 * watch of `stainlex docs`, and `build --integrate` onto the user's own branch, each run as the real CLI.
 */

/** A few builds of one target, which is not installed or compiled. */
const testTimeoutMs = 600_000;

/** How long `stainlex docs` may take to do what a test waits for. */
const watchLimitMs = 120_000;

/** What the stand-in for Astro's dev server prints once it runs. */
const serverReadyText = 'fake dev server ready';

/**
 * A stand-in for `astro/bin/astro.mjs`: it serves nothing, prints that it runs, and ends when a file named `stop`
 * appears in the site, or by itself after a while, so that a failed test leaves no process behind.
 */
const fakeAstro = `import { existsSync } from 'node:fs';
console.log('${serverReadyText}: ' + process.argv.slice(2).join(' '));
const startedAt = Date.now();
setInterval(() => {
  if (existsSync('stop') || Date.now() - startedAt > ${String(watchLimitMs * 2)}) process.exit(0);
}, 100);
`;

/** The user's own files, by path. */
const guidePath = 'src/content/docs/guides/start.mdx';
const guide = `---\ntitle: Start here\n---\n\nimport { Card } from '@astrojs/starlight/components';\n\n<Card title="Café">Prices & <b>terms</b>.</Card>\n`;

describe('the files of a docs site that are the user’s (M20 task 1566)', () => {
  let project: IDocsProject;

  beforeEach(() => {
    project = stageDocsProject('petstore-v3');
  });

  afterEach(() => {
    removeDocsProject(project);
  });

  /** Edits the site as a user does: a guide, another title and plugin, and another dependency and script. */
  function editSite(): void {
    const edit = (path: string, change: (text: string) => string): void => {
      writeFileSync(
        join(project.sitePath, path),
        change(readFileSync(join(project.sitePath, path), 'utf8')),
      );
    };
    mkdirSync(dirname(join(project.sitePath, guidePath)), { recursive: true });
    writeFileSync(join(project.sitePath, guidePath), guide);
    edit('astro.config.mjs', (text) =>
      replaceOnce(
        replaceOnce(text, 'title: "petstore"', "title: 'The Pet Store'"),
        'plugins: [stainlexDocs()]',
        "plugins: [stainlexDocs(), { name: 'mine', hooks: {} }]",
      ),
    );
    edit('package.json', (text) =>
      replaceOnce(
        text,
        '"dev": "astro dev"',
        '"dev": "astro dev --open",\n    "mine": "node mine.mjs"',
      ),
    );
  }

  /** Renames a method in the config, so that the next build has something to write. */
  function renameMethod(from: string, to: string): void {
    const path = join(project.directory, 'stainlex.yml');
    writeFileSync(
      path,
      replaceOnce(
        readFileSync(path, 'utf8'),
        `      ${from}: get /user/`,
        `      ${to}: get /user/`,
      ),
    );
  }

  /** Renames the organisation, so that stainlex would write another title, package name and home page now. */
  function renameOrganization(): void {
    const path = join(project.directory, 'stainlex.yml');
    writeFileSync(
      path,
      replaceOnce(
        readFileSync(path, 'utf8'),
        'organization:\n  name: petstore',
        'organization:\n  name: pet-shop',
      ),
    );
  }

  /** The methods of `users` the site documents now. */
  function listUserMethods(): string[] {
    return Object.keys(readSdkJson(project).resources.users?.methods ?? {});
  }

  /** Reads every file of the site that is the user's, by path; `latin1` keeps every byte. */
  function readUserFiles(): Record<string, string> {
    const files = readdirSync(project.sitePath, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) =>
        join(entry.parentPath, entry.name)
          .slice(project.sitePath.length + 1)
          .split(sep)
          .join('/'),
      )
      .filter((path) => !/^(src\/stainlex|node_modules|\.git)\//u.test(path));
    return Object.fromEntries(
      files.sort().map((path) => [path, readFileSync(join(project.sitePath, path), 'latin1')]),
    );
  }

  /** Builds the docs target, and fails on an Error. */
  async function build(...args: string[]): Promise<string[]> {
    const { exitCode, report } = await runDocsCli(
      project,
      ['build', '--target', 'docs', '--skip-tests', ...args],
      gitIdentity,
    );
    expect(
      report.diagnostics
        .filter(({ severity }) => severity === DiagnosticSeverity.error)
        .map(({ code, message }) => `${code}: ${message}`),
    ).toEqual([]);
    expect(exitCode).toBe(0);
    return report.diagnostics.map(({ code }) => code);
  }

  it(
    'keeps a user guide across stainlex docs rebuilds',
    async () => {
      await build();
      editSite();
      const written = readUserFiles();
      expect(Object.keys(written)).toContain(guidePath);

      renameMethod('login', 'sign_in');
      renameOrganization();
      await build();

      expect(listUserMethods()).toContain('sign_in');
      expect(readUserFiles()).toEqual(written);

      const astroScript = join(project.sitePath, 'node_modules/astro/bin/astro.mjs');
      mkdirSync(dirname(astroScript), { recursive: true });
      writeFileSync(astroScript, fakeAstro);
      const docs = spawn(process.execPath, toCliArguments(['docs']), {
        cwd: project.directory,
        env: toCliEnvironment(project),
      });
      let printed = '';
      const exited = new Promise<number | null>((resolve) => {
        docs.once('exit', resolve);
      });
      docs.stdout.on('data', (chunk: Buffer) => (printed += chunk.toString('utf8')));
      docs.stderr.on('data', (chunk: Buffer) => (printed += chunk.toString('utf8')));
      try {
        await waitUntil(
          () => printed.includes(serverReadyText),
          () => printed,
        );
        expect(printed).toContain(`${serverReadyText}: dev --host localhost`);

        renameMethod('logout', 'sign_out');
        await waitUntil(
          () => listUserMethods().includes('sign_out'),
          () => printed,
        );

        expect(listUserMethods()).toContain('sign_in');
        expect(readUserFiles()).toEqual(written);
      } finally {
        // The server ends, and `stainlex docs` with it: no signal that Windows would not deliver.
        writeFileSync(join(project.sitePath, 'stop'), '');
        await exited;
      }
      expect(printed).toContain('dev server');
    },
    testTimeoutMs,
  );

  it(
    'keeps an edited astro.config.mjs under --integrate',
    async () => {
      const configPath = join(project.directory, 'stainlex.yml');
      writeFileSync(
        configPath,
        replaceOnce(
          readFileSync(configPath, 'utf8'),
          '  docs: {}\n',
          '  docs: { production_repo: acme/acme-docs#main }\n',
        ),
      );
      const remote = join(project.root, 'remotes/acme/acme-docs.git');
      const clone = project.sitePath;
      mkdirSync(remote, { recursive: true });
      mkdirSync(clone, { recursive: true });
      runGit(remote, ['init', '--quiet', '--bare', '--initial-branch=main']);
      runGit(clone, ['init', '--quiet', '--initial-branch=main']);
      runGit(clone, ['commit', '--quiet', '--allow-empty', '-m', 'first']);
      runGit(clone, ['branch', 'generated']);
      runGit(clone, ['branch', 'next']);
      runGit(clone, ['remote', 'add', 'origin', remote]);
      runGit(clone, ['push', '--quiet', 'origin', 'main', 'generated', 'next']);

      await build('--integrate');
      runGit(clone, ['switch', '--quiet', 'next']);
      editSite();
      const written = readUserFiles();
      runGit(clone, ['add', '--all']);
      runGit(clone, ['commit', '--quiet', '-m', 'the user']);
      runGit(clone, ['switch', '--quiet', 'main']);

      renameMethod('login', 'sign_in');
      renameOrganization();
      const codes = await build('--integrate');

      expect(codes).not.toContain('Repo/ConflictPrOpened');
      runGit(clone, ['switch', '--quiet', 'next']);
      expect(listUserMethods()).toContain('sign_in');
      expect(readUserFiles()).toEqual(written);
      expect(runGit(clone, ['show', 'generated:astro.config.mjs'])).not.toContain('The Pet Store');
    },
    testTimeoutMs,
  );
});

/** Who the commits of `build --integrate` are by, on a machine with no Git identity. */
const gitIdentity: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: 'spec',
  GIT_AUTHOR_EMAIL: 'spec@example.invalid',
  GIT_COMMITTER_NAME: 'spec',
  GIT_COMMITTER_EMAIL: 'spec@example.invalid',
};

/**
 * Waits until something is so. A check that throws, as while a file is being replaced, is not yet so.
 *
 * @param isReached - the check.
 * @param describe - what to print when it never is.
 */
async function waitUntil(isReached: () => boolean, describe: () => string): Promise<void> {
  const deadline = Date.now() + watchLimitMs;
  const check = (): boolean => {
    try {
      return isReached();
    } catch {
      return false;
    }
  };
  while (!check()) {
    if (Date.now() > deadline) {
      throw new Error(`it did not happen in time; stainlex printed:\n${describe()}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
