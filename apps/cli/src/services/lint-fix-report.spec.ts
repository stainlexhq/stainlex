import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore } from '@stainlex/core';
import { Ajv } from 'ajv';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { replaceOnce } from '../../../../test/support/replace-once.mjs';
import { cliResultSchema } from '../schemas/cli-result.schema.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/** The acme fixture's `readme` section: leaving it out raises the fixable `Config/DefaultApplied`. */
const readmeSection = [
  'readme:',
  '  example_requests:',
  '    default: { type: request, endpoint: post /accounts, params: { name: Jane } }',
  '',
].join('\n');

/**
 * `stainlex lint --fix` says what it changed (M18 task 1365), through the real pipeline on a copy of
 * the acme fixture.
 */
describe('stainlex lint --fix report', () => {
  let workspace: string;

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'stainlex-lint-fix-report-spec-'));
    cpSync(fixtureDirectory, workspace, { recursive: true });
    const configPath = join(workspace, 'stainless.yml');
    writeFileSync(configPath, replaceOnce(readFileSync(configPath, 'utf8'), readmeSection, ''));
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  /**
   * Runs `stainlex lint --fix` in the workspace.
   *
   * @param format - `--format`.
   * @returns what it printed on stdout.
   */
  async function runLintFix(format: string): Promise<string> {
    const reporter = new CapturingReporter();
    await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', 'lint', '--fix', '--format', format], workspace);
    return reporter.stdout;
  }

  it('prints each applied patch', async () => {
    const stdout = await runLintFix('pretty');

    expect(stdout.split('\n')).toContain('added `readme: {}` (Config/DefaultApplied)');
  });

  it('lists each applied patch under applied in the json result, which validates against the schema', async () => {
    const report: unknown = JSON.parse(await runLintFix('json'));

    expect(new Ajv({ allErrors: true }).validate(cliResultSchema, report)).toBe(true);
    expect(report).toMatchObject({
      applied: [{ code: 'Config/DefaultApplied', description: 'added `readme: {}`' }],
    });
  });
});
