import {
  createStainlexCore,
  type IStainlexCore,
  type IStatusInitOutcome,
  type IStatusInitRequest,
} from '@stainlex/core';
import { FakeClock } from '@stainlex/monitor/test-support';
import { statusConfigSchema } from '@stainlex/status';
import { describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** What one run of `status init` gave a spec. */
interface IStatusInitCommandResult {
  exitCode: ExitCode;
  reporter: CapturingReporter;
  requests: IStatusInitRequest[];
}

describe('stainlex status schema (F50, task 1739)', () => {
  it.each([[[]], [['--format', 'json']]])(
    'prints the schema the loader uses with the flags %j',
    async (flags) => {
      const reporter = new CapturingReporter();
      const exitCode = await new CliProgramService(
        () =>
          createStainlexCore({
            clock: new FakeClock(new Date('2026-12-29T10:00:00.000Z')),
            random: { nextFloat: () => 0.5 },
          }),
        reporter,
        new ExitCodeService(),
        new FakeHostProcess(),
      ).run(['node', 'stainlex', 'status', 'schema', ...flags], process.cwd());

      expect(exitCode).toBe(ExitCode.success);
      expect(JSON.parse(reporter.stdout)).toEqual(statusConfigSchema);
    },
  );
});

describe('stainlex status init (F50, task 1771)', () => {
  const nextCommand =
    'docker compose up -d --wait && docker compose exec status stainlex status sign-in-link --email <your address>';
  const written: IStatusInitOutcome = {
    plannedPaths: ['status.yml', '.env'],
    writtenPaths: ['status.yml', '.env'],
    diagnostics: [],
    isFailing: false,
    publicUrl: 'https://status.example.com',
    nextCommand,
  };

  /** Runs `status init` over a pipeline that answers with an outcome. */
  async function runInit(
    flags: readonly string[],
    outcome: IStatusInitOutcome,
  ): Promise<IStatusInitCommandResult> {
    const requests: IStatusInitRequest[] = [];
    const core = createStainlexCore({
      clock: new FakeClock(new Date('2026-12-29T10:00:00.000Z')),
      random: { nextFloat: () => 0.5 },
    });
    const stainlexCore: IStainlexCore = {
      ...core,
      loadStatus: async (): ReturnType<IStainlexCore['loadStatus']> => ({
        ...(await core.loadStatus()),
        init: (request): Promise<IStatusInitOutcome> => {
          requests.push(request);
          return Promise.resolve(outcome);
        },
      }),
    };
    const reporter = new CapturingReporter();
    const exitCode = await new CliProgramService(
      () => stainlexCore,
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', 'status', 'init', ...flags], process.cwd());
    return { exitCode, reporter, requests };
  }

  it('prints the files and the whole of step 4 on one line', async () => {
    const { exitCode, reporter, requests } = await runInit(
      ['--page', 'status.example.com', '--admin', 'admin.example.net', '--store', 's3://acme'],
      written,
    );

    expect(exitCode).toBe(ExitCode.success);
    expect(requests).toMatchObject([
      { page: 'status.example.com', admin: 'admin.example.net', store: 's3://acme' },
    ]);
    expect(reporter.stdout).toContain('Wrote status.yml\nWrote .env\n');
    expect(reporter.stdout.split('\n')).toContain(`  ${nextCommand}`);
  });

  it('prints one JSON document that holds the next command', async () => {
    const { reporter } = await runInit(['--store', './page', '--format', 'json'], written);

    expect(JSON.parse(reporter.stdout)).toEqual(written);
  });

  it('fails and says that nothing was written when the store is wrong', async () => {
    const { exitCode, reporter } = await runInit(['--store', 's3://acme'], {
      ...written,
      plannedPaths: [],
      writtenPaths: [],
      isFailing: true,
      nextCommand: null,
    });

    expect(exitCode).toBe(ExitCode.failed);
    expect(reporter.stdout).toContain('Nothing was written.');
    expect(reporter.stdout).not.toContain('docker compose');
  });
});
