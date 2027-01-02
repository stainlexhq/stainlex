import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore } from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterAll, describe, expect, it } from 'vitest';

import { buildStainlessRepository } from '../../../../test/support/stainless-repo-builder.mjs';
import { ExitCode } from '../enums/exit-code.enum.js';
import type { IMigrateJsonReport } from '../interfaces/i-migrate-json-report.js';
import { migrateResultSchema } from '../schemas/migrate-result.schema.js';
import { resultSchema } from '../schemas/result.schema.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';
import { convertToStainlessLayout } from '../../../../test/support/stainless-layout-of-acme.mjs';

const importFixtures = fileURLToPath(new URL('../../../../test/fixtures/import/', import.meta.url));

const mintlifyFixture = fileURLToPath(
  new URL('../../../../test/fixtures/import/mintlify/api-block/', import.meta.url),
);

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/**
 * A documented key whose feature has not shipped and which would change the output: an Error. It
 * adds a Python target under the fixture's `targets` (`openapi.code_samples`, used before, is a
 * Note since task 1375).
 */
const unshippedKey = '  python: { package_name: acme, options: { use_eager_iterables: true } }\n';

/** Accepts that Error, with a reason, as the config's `diagnostics.ignored` does. */
const ignoreUnshippedKey = `diagnostics:
  ignored:
    Config/NotYetHonoured:
      - { reason: accepted for now }
`;

/** One CLI run: its exit code and what it printed. */
interface IMigrateRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/**
 * `stainlex migrate` through the real pipeline: the CLI program over `createStainlexCore`, run on
 * copies of the acme fixture. It only reads, so no SDK is built.
 */
describe('stainlex migrate', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-cli-migrate-'));
  let counter = 0;

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * Copies the acme fixture, with text appended to its config and a target entry placed first under
   * its `targets`, wherever that section sits.
   */
  function prepareDirectory(configAddition: string, targetEntry = ''): string {
    counter += 1;
    const directory = join(temporaryRoot, `project-${String(counter)}`);
    cpSync(fixtureDirectory, directory, { recursive: true });
    convertToStainlessLayout(directory);
    const configPath = join(directory, 'stainless.yml');
    const config = readFileSync(configPath, 'utf8').replace(
      '\ntargets:\n',
      `\ntargets:\n${targetEntry}`,
    );
    writeFileSync(configPath, `${config}${configAddition}`);
    return directory;
  }

  /** Runs one command line through the real pipeline in a directory. */
  async function runCli(directory: string, args: readonly string[]): Promise<IMigrateRun> {
    const reporter = new CapturingReporter();
    const exitCode = await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', ...args], directory);
    return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
  }

  it('is a working command, not a later-phase stub', async () => {
    const run = await runCli(prepareDirectory(''), ['migrate']);

    expect(run.stderr).not.toContain('lands in phase');
    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.stdout).toContain('# stainlex migrate report');
    expect(run.stdout.match(/^## /gmu)).toHaveLength(8);
    expect(run.stdout).toContain('| `targets.typescript.package_name` | honoured | F21 |');
    expect(run.stdout).toContain('Result: PASSED');
  });

  it('validates the JSON against the schema and against schema --result', async () => {
    const directory = prepareDirectory('', unshippedKey);
    const report = JSON.parse(
      (await runCli(directory, ['migrate', '--format', 'json'])).stdout,
    ) as IMigrateJsonReport;
    const published = JSON.parse(
      (await runCli(directory, ['schema', '--result'])).stdout,
    ) as object;

    const validate = new Ajv({ allErrors: true }).compile(migrateResultSchema);
    const validatePublished = new Ajv({ allErrors: true }).compile(published);

    expect(validate(report)).toBe(true);
    expect(validate.errors ?? []).toEqual([]);
    expect(validatePublished(report)).toBe(true);
    expect(resultSchema).toEqual(published);
    expect(report).toMatchObject({ schemaVersion: 9, result: { errorCount: 1, isFailing: true } });
    expect(report.inputs).toMatchObject({
      configPath: 'stainless.yml',
      specPaths: ['openapi.yml'],
      discoveryRule: "the workspace file's stainless_config",
    });
    expect(
      report.keys.find(({ key }) => key === 'targets.python.options.use_eager_iterables'),
    ).toEqual({
      key: 'targets.python.options.use_eager_iterables',
      status: 'notYetHonoured',
      owner: 'F22',
      diagnosticCode: 'Config/NotYetHonoured',
      replacement: null,
    });
    // The preview is linted as `init` lints it, so the unbound endpoint's Note is there too.
    expect(report.findings).toEqual([
      expect.objectContaining({
        code: 'Config/NotYetHonoured',
        key: 'targets.python.options.use_eager_iterables',
      }),
      expect.objectContaining({ code: 'Endpoint/NotConfigured', severity: 'note' }),
    ]);
  });

  it('writes both reports under --out, byte-identical on two runs', async () => {
    const directory = prepareDirectory('');

    const first = await runCli(directory, ['migrate', '--out', 'report']);
    const markdown = readFileSync(join(directory, 'report', 'migration-report.md'), 'utf8');
    const json = readFileSync(join(directory, 'report', 'migration-report.json'), 'utf8');
    const second = await runCli(directory, ['migrate', '--out', 'report']);

    expect(markdown).toBe(first.stdout);
    expect(JSON.parse(json)).toMatchObject({ schemaVersion: 9 });
    expect(second.stdout).toBe(first.stdout);
    expect(readFileSync(join(directory, 'report', 'migration-report.md'), 'utf8')).toBe(markdown);
    expect(readFileSync(join(directory, 'report', 'migration-report.json'), 'utf8')).toBe(json);
    expect(`${markdown}${json}`).not.toContain('\r');
  });

  it('exits 1 on an unsuppressed error and 0 once it is ignored', async () => {
    const failing = await runCli(prepareDirectory('', unshippedKey), ['migrate']);
    const ignored = await runCli(prepareDirectory(ignoreUnshippedKey, unshippedKey), ['migrate']);

    expect(failing.exitCode).toBe(ExitCode.failed);
    expect(failing.stdout).toContain('Result: FAILED (1 error, 0 warnings)');
    expect(ignored.exitCode).toBe(ExitCode.success);
    expect(ignored.stdout).toContain('Result: PASSED (0 errors, 0 warnings)');
  });

  it('reports a config that does not validate, and writes no file without --out', async () => {
    const directory = prepareDirectory('targets: [not, a, mapping]\n');

    const run = await runCli(directory, ['migrate']);

    expect(run.exitCode).toBe(ExitCode.failed);
    expect(run.stdout).toContain('Not available');
    expect(run.stdout).toContain('Result: FAILED');
    expect(existsSync(join(directory, 'report'))).toBe(false);
  });

  it('keeps what was found when a later part failed: only that part is null', async () => {
    const validate = new Ajv({ allErrors: true }).compile(migrateResultSchema);
    const invalidConfig = JSON.parse(
      (
        await runCli(prepareDirectory('targets: [not, a, mapping]\n'), [
          'migrate',
          '--format',
          'json',
        ])
      ).stdout,
    ) as IMigrateJsonReport;
    const brokenSpecDirectory = prepareDirectory('');
    writeFileSync(join(brokenSpecDirectory, 'openapi.yml'), 'not: an openapi document\n');
    const brokenSpec = JSON.parse(
      (await runCli(brokenSpecDirectory, ['migrate', '--format', 'json'])).stdout,
    ) as IMigrateJsonReport;

    expect(validate(invalidConfig)).toBe(true);
    expect(validate.errors ?? []).toEqual([]);
    expect(invalidConfig.inputs).toMatchObject({
      configPath: 'stainless.yml',
      transformCount: null,
    });
    expect(invalidConfig.editions).toBeNull();
    expect(invalidConfig.keys).toEqual([]);
    expect(invalidConfig.result.isFailing).toBe(true);
    expect(validate(brokenSpec)).toBe(true);
    expect(brokenSpec.inputs).toMatchObject({ configPath: 'stainless.yml', specHash: null });
    expect(brokenSpec.editions).not.toBeNull();
    expect(brokenSpec.keys.length).toBeGreaterThan(0);
    expect(brokenSpec.result.isFailing).toBe(true);
  });

  it('reports a run that stopped before the config was read: inputs and editions are null', async () => {
    const directory = prepareDirectory('');
    rmSync(join(directory, '.stainless'), { recursive: true, force: true });
    cpSync(join(directory, 'stainless.yml'), join(directory, 'other.stainless.yml'));

    const run = await runCli(directory, ['migrate', '--format', 'json']);
    const report = JSON.parse(run.stdout) as IMigrateJsonReport;
    const validate = new Ajv({ allErrors: true }).compile(migrateResultSchema);

    expect(run.exitCode).toBe(ExitCode.failed);
    expect(validate(report)).toBe(true);
    expect(validate.errors ?? []).toEqual([]);
    expect(report.inputs).toBeNull();
    expect(report.editions).toBeNull();
    expect(report.findings).toEqual([
      expect.objectContaining({ code: 'Migration/AmbiguousConfigFile', severity: 'fatal' }),
    ]);
  });

  it('records the workspace project and the transform count', async () => {
    const directory = prepareDirectory('');
    writeFileSync(
      join(directory, '.stainless', 'workspace.json'),
      JSON.stringify({
        project: 'acme',
        openapi_spec: '../openapi.yml',
        stainless_config: '../stainless.yml',
      }),
    );

    const report = JSON.parse(
      (await runCli(directory, ['migrate', '--format', 'json'])).stdout,
    ) as IMigrateJsonReport;

    expect(report.inputs).toMatchObject({ projectName: 'acme', transformCount: 0 });
  });

  it('refuses the export flags without --check-export, as a usage error', async () => {
    const run = await runCli(prepareDirectory(''), ['migrate', '--repo', 'mirror.git']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('need --check-export');
  });

  it('exits 1 on an unintegrated generated commit under --check-export, and validates the JSON', async () => {
    const directory = prepareDirectory('');
    const { mirrorPath } = buildStainlessRepository(directory, 'sdk', {
      unintegratedCommitCount: 1,
    });

    const run = await runCli(directory, [
      'migrate',
      '--check-export',
      '--repo',
      mirrorPath,
      '--format',
      'json',
    ]);
    const report = JSON.parse(run.stdout) as IMigrateJsonReport;

    expect(run.exitCode).toBe(ExitCode.failed);
    expect(new Ajv({ allErrors: true }).compile(migrateResultSchema)(report)).toBe(true);
    expect(report.findings.map(({ code }) => code)).toContain('Adoption/GeneratedNotIntegrated');
  });

  /** Commits a directory as a fresh git repository, so an import's moves are restorable. */
  function commitDirectory(directory: string): string {
    const git = (...gitArguments: string[]): string =>
      execFileSync(
        'git',
        ['-c', 'user.name=stainlex', '-c', 'user.email=stainlex@example.invalid', ...gitArguments],
        { cwd: directory, encoding: 'utf8' },
      );
    git('init', '-q', '-b', 'main');
    git('config', 'core.autocrlf', 'false');
    git('add', '.');
    git('commit', '-q', '-m', 'Stainless project');
    return directory;
  }

  it('previews every planned change and writes nothing', async () => {
    const directory = prepareDirectory('');

    const run = await runCli(directory, ['migrate']);

    expect(run.stdout).toContain('## Files');
    expect(run.stdout).toContain('The stainless import would change these files.');
    expect(run.stdout).toContain('- move `stainless.yml` to `stainlex.yml`');
    expect(run.stdout).toContain(
      '- move `.stainless/workspace.json` to `.stainlex/workspace.json`',
    );
    expect(run.stdout).not.toContain('- write `stainlex.yml`');
    expect(run.stdout).toContain('## Outside the repository');
    expect(existsSync(join(directory, 'stainless.yml'))).toBe(true);
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);
  });

  it('applies under --write exactly as init does, byte for byte', async () => {
    const migrated = commitDirectory(prepareDirectory(''));
    const initialised = commitDirectory(prepareDirectory(''));

    const write = await runCli(migrated, ['migrate', '--write']);
    const init = await runCli(initialised, ['init']);

    expect(write.stderr).toContain('To undo, before you commit');
    expect(init.exitCode).toBe(ExitCode.success);
    expect(existsSync(join(migrated, 'stainless.yml'))).toBe(false);
    for (const file of ['stainlex.yml', '.stainlex/workspace.json', '.stainlex/.gitignore']) {
      expect(readFileSync(join(migrated, file), 'utf8')).toBe(
        readFileSync(join(initialised, file), 'utf8'),
      );
    }
  });

  it('says there is nothing to migrate when stainlex.yml is the config', async () => {
    const directory = prepareDirectory('');
    renameSync(join(directory, 'stainless.yml'), join(directory, 'stainlex.yml'));
    rmSync(join(directory, '.stainless'), { recursive: true });

    const run = await runCli(directory, ['migrate']);

    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.stdout).toContain('Nothing to migrate: `stainlex.yml` is the config.');
    expect(run.stdout).not.toContain('## Files');
  });

  it('previews a foreign source beside stainlex.yml with --from, and never writes over it', async () => {
    const directory = prepareDirectory('');
    renameSync(join(directory, 'stainless.yml'), join(directory, 'stainlex.yml'));
    rmSync(join(directory, '.stainless'), { recursive: true });
    cpSync(mintlifyFixture, directory, { recursive: true });
    const config = readFileSync(join(directory, 'stainlex.yml'), 'utf8');

    const preview = await runCli(directory, ['migrate', '--from', 'mintlify']);
    const write = await runCli(directory, ['migrate', '--from', 'mintlify', '--write']);

    expect(preview.stdout).toContain(
      '`stainlex.yml` is already the config, so `--write` refuses this import',
    );
    expect(preview.stdout).not.toContain('would change these files');
    expect(write.exitCode).toBe(ExitCode.usage);
    expect(write.stderr).toContain('never writes a mintlify import over it');
    expect(readFileSync(join(directory, 'stainlex.yml'), 'utf8')).toBe(config);
  });

  it('previews a foreign project that has no stainlex config yet, and passes', async () => {
    const directory = mkdtempSync(join(temporaryRoot, 'foreign-'));
    cpSync(mintlifyFixture, directory, { recursive: true });

    const run = await runCli(directory, ['migrate']);

    expect(run.stdout).toContain('The mintlify import would change these files.');
    expect(run.stdout).toContain('- write `stainlex.yml`');
    expect(run.stdout).toContain('Result: PASSED');
    expect(run.exitCode).toBe(ExitCode.success);
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(false);
  });

  it('applies when --config names the Stainless file the import moves', async () => {
    const directory = commitDirectory(prepareDirectory(''));

    const run = await runCli(directory, ['migrate', '--config', 'stainless.yml', '--write']);

    expect(run.exitCode).toBe(ExitCode.success);
    expect(run.stdout).toContain('The stainless import changed these files.');
    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(true);
  });

  it('still prints the undo when the migrated project has no spec to report on', async () => {
    const directory = prepareDirectory('');
    rmSync(join(directory, 'openapi.yml'));
    rmSync(join(directory, '.stainless'), { recursive: true });
    commitDirectory(directory);

    const run = await runCli(directory, ['migrate', '--write']);

    expect(existsSync(join(directory, 'stainlex.yml'))).toBe(true);
    expect(run.stderr).toContain('To undo, before you commit');
    expect(run.stderr).toContain('error: ');
    expect(run.stdout).toContain('Result: FAILED');
    expect(run.exitCode).toBe(ExitCode.usage);
  });

  it.each([['init'], ['migrate']])(
    'names each source found and its --from value when %s finds several',
    async (command) => {
      const directory = prepareDirectory('');
      cpSync(mintlifyFixture, directory, { recursive: true });

      const run = await runCli(directory, [command]);

      expect(run.exitCode).toBe(ExitCode.failed);
      expect(run.stderr).toContain('--from stainless (found ');
      expect(run.stderr).toContain('--from mintlify (found docs.json)');
    },
  );

  it('takes --api, --target and --org, as init does', async () => {
    const directory = mkdtempSync(join(temporaryRoot, 'choices-'));
    cpSync(join(importFixtures, 'fern', 'two-apis'), directory, { recursive: true });

    const several = await runCli(directory, ['migrate']);
    const chosen = await runCli(directory, ['migrate', '--api', 'beta', '--org', 'Plants']);

    expect(several.stdout).toContain('Pick one with `--api <name>`');
    expect(chosen.stdout).not.toContain('Import/MultipleApis');
    expect(chosen.stdout).toContain('- write `stainlex.yml`');
  });

  it('lists every file --write creates, the .gitignore included', async () => {
    const directory = commitDirectory(prepareDirectory(''));
    const preview = await runCli(directory, ['migrate']);
    const write = await runCli(directory, ['migrate', '--write']);
    const filesOf = (report: string): readonly string[] =>
      (report.split('## Files')[1]?.split('## Outside')[0] ?? '')
        .split('\n')
        .filter((line) => line.startsWith('- '));

    expect(filesOf(preview.stdout)).toContain('- write `.stainlex/.gitignore`');
    expect(filesOf(write.stdout)).toEqual(filesOf(preview.stdout));
  });

  it('tells the next step that is true for the source and the mode', async () => {
    const fern = mkdtempSync(join(temporaryRoot, 'next-'));
    // Its spec holds an operation that TypeScript cannot write yet, so the import ends with an Error.
    cpSync(join(importFixtures, 'fern', 'annotations'), fern, { recursive: true });
    const stainless = prepareDirectory('');

    const preview = await runCli(stainless, ['migrate']);
    const failedPreview = await runCli(fern, ['migrate']);
    const failedWrite = await runCli(fern, ['migrate', '--write']);

    expect(preview.stdout).toContain('Apply the import with `stainlex migrate --write`');
    expect(failedPreview.stdout).toContain(
      'Apply the import with `stainlex migrate --write`, or `stainlex init`: it writes `stainlex.yml` with these findings open.',
    );
    expect(failedPreview.stdout).not.toContain('run `stainlex migrate` again');
    expect(failedWrite.stdout).toContain(
      'Resolve every Error and Fatal in `stainlex.yml`, then run `stainlex lint`.',
    );
    expect(failedWrite.stdout).not.toContain('run `stainlex migrate` again');
  });

  it('refuses --allow-dirty without --write, as a usage error', async () => {
    const run = await runCli(prepareDirectory(''), ['migrate', '--allow-dirty']);

    expect(run.exitCode).toBe(ExitCode.usage);
    expect(run.stderr).toContain('--allow-dirty changes files, so it needs --write.');
  });
});
