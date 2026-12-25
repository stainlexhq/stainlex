import { createStainlexCore, MigrationKeyStatus } from '@stainlex/core';
import { FakeClock } from '@stainlex/monitor/test-support';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { ExplainSubjectKind } from '../enums/explain-subject-kind.enum.js';
import type { IExplainJsonReport } from '../interfaces/i-explain-json-report.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** One CLI run: its exit code and what it printed. */
interface IExplainRun {
  exitCode: ExitCode;
  stdout: string;
  stderr: string;
}

/** Runs one command line over the real pipeline. */
async function run(...args: readonly string[]): Promise<IExplainRun> {
  const reporter = new CapturingReporter();
  const exitCode = await new CliProgramService(
    () =>
      createStainlexCore({
        clock: new FakeClock(new Date('2026-12-25T10:00:00.000Z')),
        random: { nextFloat: () => 0.5 },
      }),
    reporter,
    new ExitCodeService(),
    new FakeHostProcess(),
  ).run(['node', 'stainlex', ...args], import.meta.dirname);
  return { exitCode, stdout: reporter.stdout, stderr: reporter.stderr };
}

/** Explains a subject under `--format json`, failing the spec unless it exits `0`. */
async function explain(subject: string): Promise<IExplainJsonReport> {
  const { exitCode, stdout, stderr } = await run('explain', subject, '--format', 'json');
  expect(stderr).toBe('');
  expect(exitCode).toBe(ExitCode.success);
  return JSON.parse(stdout) as IExplainJsonReport;
}

describe('stainlex explain', () => {
  it('explains Config/UndocumentedKey with severities, owner and meaning', async () => {
    const report = await explain('Config/UndocumentedKey');

    expect(report).toMatchObject({
      subject: 'Config/UndocumentedKey',
      kind: ExplainSubjectKind.diagnosticCode,
      diagnostic: {
        code: 'Config/UndocumentedKey',
        allowedSeverities: ['warning', 'error'],
        owner: 'F2',
      },
      configKey: null,
    });
    expect(report.diagnostic?.meaning).not.toBe('');

    const { stdout } = await run('explain', 'Config/UndocumentedKey');
    expect(stdout).toBe(
      `Config/UndocumentedKey\nSeverities: warning, error\nOwner: F2\n\n${report.diagnostic?.meaning ?? ''}\n`,
    );
  });

  it('explains targets.node with its classification and schema subtree', async () => {
    const report = await explain('targets.node');

    expect(report).toMatchObject({
      kind: ExplainSubjectKind.configKey,
      diagnostic: null,
      configKey: {
        keyPath: 'targets.node',
        status: MigrationKeyStatus.renamed,
        replacement: 'targets.typescript',
      },
    });
    expect(report.configKey?.schema).not.toBeNull();
    expect(() => new Ajv({ strict: false }).compile(report.configKey?.schema ?? {})).not.toThrow();

    const { stdout } = await run('explain', 'targets.node');
    expect(stdout).toContain('Status: renamed\nRead as: targets.typescript\n');
    expect(stdout).toContain('\nSchema:\n{');
  });

  it('refuses an unknown subject naming the nearest code and key', async () => {
    const misspeltCode = await run('explain', 'Config/UndocumentdKey');
    expect(misspeltCode.exitCode).toBe(ExitCode.usage);
    expect(misspeltCode.stdout).toBe('');
    expect(misspeltCode.stderr).toContain(
      'Config/UndocumentdKey is neither a diagnostic code nor a config key. Nearest diagnostic code: Config/UndocumentedKey. Nearest config key: none is close.',
    );

    const misspeltKey = await run('explain', 'client_setings');
    expect(misspeltKey.exitCode).toBe(ExitCode.usage);
    expect(misspeltKey.stderr).toContain(
      'Nearest diagnostic code: none is close. Nearest config key: client_settings.',
    );
  });

  it.each(['', ' ', '__proto__', 'constructor', 'organization.toString'])(
    'refuses the subject "%s", which names no key',
    async (subject) => {
      const { exitCode, stdout } = await run('explain', subject);

      expect(exitCode).toBe(ExitCode.usage);
      expect(stdout).toBe('');
    },
  );

  it('prints a document that validates against schema --result', async () => {
    const { stdout } = await run('schema', '--result');
    const validate = new Ajv({ strict: false }).compile(JSON.parse(stdout) as object);

    for (const subject of [
      'Config/UndocumentedKey',
      'targets.node',
      'targets.typescript.package_name',
      'resources.*.methods',
    ]) {
      const report = await explain(subject);
      expect(validate(report), JSON.stringify(validate.errors)).toBe(true);
    }
  });
});
