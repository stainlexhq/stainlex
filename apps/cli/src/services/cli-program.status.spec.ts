import { createStainlexCore } from '@stainlex/core';
import { FakeClock } from '@stainlex/monitor/test-support';
import { statusConfigSchema } from '@stainlex/status';
import { describe, expect, it } from 'vitest';

import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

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
