import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStainlexCore } from '@stainlex/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApiDocument } from '../../../../packages/status-server/src/services/api-document.function.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

/** The models that several resources use, which `init` leaves with one of them. */
const sharedModelLines = /^ +(?:component|incident_update): "#\/components\/schemas\/\w+"\n/gm;

/**
 * Corrects the config that `init` guesses, as its findings about it say. The document stays as it is.
 *
 * @param config - the guessed config.
 * @returns the corrected one.
 */
function correctConfig(config: string): string {
  const shared = '      component: "#/components/schemas/Component"\n';
  const updates = '      incident_update: "#/components/schemas/IncidentUpdate"\n';
  return `${config
    .replace(sharedModelLines, '')
    .replace(/^ +models:\n(?: +#.*\n)+(?= +methods:)/gm, '')
    .replace(/^ +paginated: true\n/gm, '')
    .replace('  $shared:\n    models:\n', `  $shared:\n    models:\n${shared}${updates}`)}readme: {}
`;
}

/** The screen "API" of a status page's admin says what stainlex makes of its `openapi.json` (F50, D264). */
describe("the status page's OpenAPI document in stainlex (F50, task 1783)", () => {
  let workspace = '';

  beforeEach(() => {
    workspace = mkdtempSync(join(tmpdir(), 'stainlex-status-api-'));
    writeFileSync(join(workspace, 'openapi.json'), JSON.stringify(buildApiDocument(), null, 2));
  });

  afterEach(() => {
    rmSync(workspace, { recursive: true, force: true });
  });

  /** Runs a command, and gives its exit code and what it printed. */
  async function run(...args: string[]): Promise<[ExitCode, string]> {
    const reporter = new CapturingReporter();
    const code = await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', ...args], workspace);
    return [code, `${reporter.stdout}${reporter.stderr}`];
  }

  it('is read by stainlex without a diagnostic', async () => {
    await run('init', '--org', 'acme');
    const [, guessed] = await run('lint');
    // What is left to correct is in the config that was guessed, never in the document.
    expect(guessed).not.toMatch(/^(?:error|warning|note) \S+ openapi\.json/m);

    const configPath = join(workspace, 'stainlex.yml');
    writeFileSync(configPath, correctConfig(readFileSync(configPath, 'utf8')));
    const [code, printed] = await run('lint');
    // Both are about the config: its edition, and lists that say nothing of a next page.
    expect(
      [...printed.matchAll(/^(?:error|warning|note) (\S+)/gm)].map(([, name]) => name),
    ).toEqual(['Config/NormalizerV2Unverified', 'Pagination/NotConfigured']);
    expect(code).toBe(ExitCode.success);
  });
});
