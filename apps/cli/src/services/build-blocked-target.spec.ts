import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore } from '@stainlex/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/**
 * A target blocked by a shape it cannot write exits `1` whether or not the workspace file gives it
 * an output path (M18 task 1314, C8: SG transcripts `08` and `09`).
 */
describe('stainlex build with a target blocked by an unwritable shape', () => {
  let workspace: string;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'stainlex-blocked-target-spec-'));
    cpSync(fixtureDirectory, workspace, { recursive: true });
    const configPath = join(workspace, 'stainless.yml');
    writeFileSync(
      configPath,
      replaceOnce(
        readFileSync(configPath, 'utf8'),
        '      create: post /accounts\n',
        '      create: post /accounts\n      audit: get /accounts/audit\n',
      ),
    );
    const specPath = join(workspace, 'openapi.yml');
    const auditPath = [
      '  /accounts/audit:',
      '    get:',
      '      parameters:',
      '        - { name: session, in: cookie, schema: { type: string } }',
      "      responses: { '204': { description: Audited. } }",
      '',
    ].join('\n');
    writeFileSync(
      specPath,
      replaceOnce(
        readFileSync(specPath, 'utf8'),
        '  /internal/health:\n',
        `${auditPath}  /internal/health:\n`,
      ),
    );
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  /**
   * Runs `stainlex build` in the workspace.
   *
   * @returns the CLI's exit code.
   */
  async function runBuild(): Promise<ExitCode> {
    return new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      new CapturingReporter(),
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', 'build', '--skip-tests', '--format', 'json'], workspace);
  }

  it('exits 1 for a target blocked by an unwritable shape', async () => {
    expect(await runBuild()).toBe(ExitCode.failed);
  });

  it('exits 1 for a blocked target the workspace file gives no output path', async () => {
    writeFileSync(
      join(workspace, '.stainless/workspace.json'),
      '{"openapi_spec":"../openapi.yml","stainless_config":"../stainless.yml","targets":{}}',
    );

    expect(await runBuild()).toBe(ExitCode.failed);
  });
});
