import {
  type IBuildRequest,
  type IInitOutcome,
  type IInitRequest,
  ImportFileChangeKind,
  ImportSource,
  type IStainlexCore,
  UndoShellKind,
} from '@stainlex/core';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { laterPhaseCommands } from '../constants/later-phase-commands.constant.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { cliResultSchema } from '../schemas/cli-result.schema.js';
import { CliProgramService } from './cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
  uncalledWorkspaceWatchAndConformanceMethods,
} from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** What the fake pipeline answers `init` with: a first config and its workspace file. */
const passingInitOutcome: IInitOutcome = {
  diagnostics: [],
  writtenTargets: [],
  failedTargets: [],
  error: null,
  isFailing: false,
  configPath: 'stainlex.yml',
  workspaceFilePath: '.stainlex/workspace.json',
  existingConfigPath: null,
  unnamedConfigPaths: [],
  import: null,
};

/** What the fake pipeline answers an `init` that imported a Stainless project with. */
const importedInitOutcome: IInitOutcome = {
  ...passingInitOutcome,
  workspaceFilePath: null,
  import: {
    source: ImportSource.stainless,
    existingConfigPath: null,
    fileChanges: [
      { kind: ImportFileChangeKind.move, path: 'stainless.yml', destination: 'stainlex.yml' },
    ],
    checklist: [
      { location: '.github/workflows/sync.yml:13', action: 'Remove the upload-openapi-spec step.' },
    ],
    isSourceRetired: true,
    undo: {
      directory: '/work',
      shell: UndoShellKind.posix,
      commands: [
        "git --literal-pathspecs restore --source=HEAD --staged --worktree -- 'stainless.yml'",
      ],
    },
  },
};

/** What `runCli` returns: the exit code, what was printed and the requests `init` received. */
interface IInitCliRun {
  exitCode: ExitCode;
  reporter: CapturingReporter;
  requests: IInitRequest[];
}

/** Runs one command line against a fake pipeline whose `init` answers with `outcome`. */
async function runCli(
  args: readonly string[],
  outcome: IInitOutcome = passingInitOutcome,
): Promise<IInitCliRun> {
  const requests: IInitRequest[] = [];
  const stainlexCore: IStainlexCore = {
    version: '9.9.9',
    build: () => Promise.reject(new Error('unexpected build')),
    lint: () => Promise.reject(new Error('unexpected lint')),
    transformSpec: () => Promise.reject(new Error('unexpected transformSpec')),
    configSchema: {},
    stop: () => Promise.resolve(),
    kill: () => undefined,
    ...uncalledWorkspaceWatchAndConformanceMethods,
    init: (request) => {
      requests.push(request);
      return Promise.resolve(outcome);
    },
  };
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () => stainlexCore,
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', ...args], '/work');
  return { exitCode, reporter, requests };
}

describe('stainlex init', () => {
  it('no longer lists init as a later-phase command', async () => {
    const { exitCode, reporter, requests } = await runCli([
      'init',
      '--org',
      'acme',
      '--spec',
      's.yml',
    ]);

    expect(laterPhaseCommands.map(({ name }) => name)).not.toContain('init');
    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([expect.objectContaining({ org: 'acme', specOverrides: ['s.yml'] })]);
    expect(reporter.stdout).toContain('Wrote stainlex.yml\nWrote .stainlex/workspace.json\n');
  });

  it('takes a --config that names the Stainless config to import', async () => {
    const { exitCode, requests } = await runCli(['init', '--config', 'api/stainless.yml']);

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toEqual([expect.objectContaining({ configOverride: 'api/stainless.yml' })]);
  });

  it.each([
    [['--config', 'stainlex.yml'], '--config can only name the Stainless config to import'],
    [['--config', 'stainless.yml', '--from', 'fern'], '--from fern another kind of project'],
  ])('refuses %j', async (flags, message) => {
    const { exitCode, reporter, requests } = await runCli(['init', ...flags]);

    expect(exitCode).toBe(ExitCode.usage);
    expect(requests).toEqual([]);
    expect(reporter.stderr).toContain(message);
  });

  it.each([
    [['api/stainlex.yml'], 'then run `stainlex --config api/stainlex.yml build`.'],
    [
      ['alpha.stainlex.yml', 'beta.stainlex.yml'],
      'then run `stainlex --config alpha.stainlex.yml build` and `stainlex --config beta.stainlex.yml build`.',
    ],
  ])('names each config discovery does not find in the next step: %j', async (paths, step) => {
    const { reporter } = await runCli(['init'], {
      ...importedInitOutcome,
      unnamedConfigPaths: paths,
    });

    expect(reporter.stdout).toContain(`Next: review and commit these changes, ${step}\n`);
  });

  it('prints the import: the files, the steps outside the repository and the undo', async () => {
    const { reporter } = await runCli(['init'], importedInitOutcome);

    expect(reporter.stdout).toContain(
      [
        'Imported the stainless project.',
        'Files:',
        '  move stainless.yml -> stainlex.yml',
        'Outside the repository:',
        '  .github/workflows/sync.yml:13: Remove the upload-openapi-spec step.',
        'To undo, before you commit (after it, use git revert), run in a POSIX shell, in /work:',
        "  git --literal-pathspecs restore --source=HEAD --staged --worktree -- 'stainless.yml'",
      ].join('\n'),
    );
  });

  it('prints a JSON document that validates against the v8 result schema, with import', async () => {
    const imported = await runCli(['init', '--format', 'json'], importedInitOutcome);
    const guessed = await runCli(['init', '--format', 'json']);
    const validate = new Ajv({ allErrors: true }).compile(cliResultSchema);

    const importedDocument: unknown = JSON.parse(imported.reporter.stdout);
    const guessedDocument: unknown = JSON.parse(guessed.reporter.stdout);

    expect(validate(importedDocument), JSON.stringify(validate.errors)).toBe(true);
    expect(validate(guessedDocument), JSON.stringify(validate.errors)).toBe(true);
    expect(importedDocument).toMatchObject({ schemaVersion: 8, import: { source: 'stainless' } });
    expect(guessedDocument).toMatchObject({ import: null });
  });

  it('passes --from, --api and --allow-dirty to init, and nothing by default', async () => {
    const chosen = await runCli(['init', '--from', 'fern', '--api', 'plants', '--allow-dirty']);
    const detected = await runCli(['init']);

    expect(chosen.requests).toEqual([
      expect.objectContaining({ from: ImportSource.fern, apiName: 'plants', isDirtyAllowed: true }),
    ]);
    expect(detected.requests).toEqual([
      expect.objectContaining({ from: null, apiName: null, isDirtyAllowed: false }),
    ]);
  });

  it('refuses a --from that names no import source, as a usage error', async () => {
    const { exitCode, requests } = await runCli(['init', '--from', 'readme']);

    expect(exitCode).toBe(ExitCode.usage);
    expect(requests).toEqual([]);
  });

  it('passes each --target to init, and none by default', async () => {
    const chosen = await runCli(['init', '--target', 'python', '--target', 'go']);
    const unchosen = await runCli(['init']);

    expect(chosen.requests[0]?.targets).toEqual(['python', 'go']);
    expect(unchosen.requests[0]?.targets).toEqual([]);
  });

  it('says the project is already set up, names the next command and exits 0', async () => {
    const outcome = {
      ...passingInitOutcome,
      configPath: null,
      workspaceFilePath: null,
      existingConfigPath: 'stainlex.yml',
    };
    const pretty = await runCli(['init'], outcome);
    const json = await runCli(['init', '--format', 'json'], outcome);

    expect(pretty.exitCode).toBe(ExitCode.success);
    expect(pretty.reporter.stdout).toBe(
      'stainlex.yml is already the config, so there is nothing to set up. No file was changed.\nNext: run `stainlex build`.\n',
    );
    expect(JSON.parse(json.reporter.stdout)).toMatchObject({ existingConfig: 'stainlex.yml' });
  });

  it('ends with the next step that is true for the source', async () => {
    const importedSummary = importedInitOutcome.import;
    if (importedSummary === null) {
      throw new Error('the fixture imports');
    }
    const failing = (source: ImportSource, configPath: string | null): IInitOutcome => ({
      ...importedInitOutcome,
      configPath,
      isFailing: true,
      import: { ...importedSummary, source, isSourceRetired: false },
    });
    const lastLineOf = async (outcome: IInitOutcome): Promise<string> =>
      (await runCli(['init'], outcome)).reporter.stdout.trimEnd().split('\n').at(-1) ?? '';

    expect(await lastLineOf(importedInitOutcome)).toBe(
      'Next: review and commit these changes, then run `stainlex build`.',
    );
    expect(await lastLineOf(passingInitOutcome)).toBe(
      'Next: review and commit these changes, then run `stainlex build`.',
    );
    expect(await lastLineOf(failing(ImportSource.stainless, 'stainlex.yml'))).toBe(
      'Next: fix the Errors above, then run `stainlex init` again to finish; the source files were kept.',
    );
    for (const source of [ImportSource.fern, ImportSource.speakeasy, ImportSource.mintlify]) {
      expect(await lastLineOf(failing(source, 'stainlex.yml'))).toBe(
        'Next: fix the Errors in stainlex.yml, then run `stainlex lint`.',
      );
      expect(await lastLineOf(failing(source, null))).toBe(
        'Next: fix the Errors above, then run `stainlex init` again.',
      );
    }
  });

  it('exits 2 and calls nothing when --config is given, because init writes a config', async () => {
    const { exitCode, requests } = await runCli(['init', '--config', 'mine.yml']);

    expect(exitCode).toBe(ExitCode.usage);
    expect(requests).toEqual([]);
  });

  it('passes the request on as a build request does', async () => {
    const { requests } = await runCli(['--fail-on', 'warning', 'init']);

    const [request] = requests;
    const expected: Partial<IBuildRequest> = {
      startDirectory: '/work',
      specOverrides: [],
      allowRemoteRefs: false,
      isVerbose: false,
      isTestStepSkipped: false,
    };
    expect(request).toMatchObject({ ...expected, org: null, failOn: 'warning' });
  });
});
