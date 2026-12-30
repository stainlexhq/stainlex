import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStainlexCore } from '@stainlex/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildApiDocument } from '../../../../packages/status-server/src/services/api-document.function.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';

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

  it('makes a config of its own for every SDK, without an error or a correction', async () => {
    const targets = ['typescript', 'python', 'go', 'cli'].flatMap((name) => ['--target', name]);
    const [initCode] = await run('init', '--org', 'acme', ...targets);
    const [code, printed] = await run('lint');

    expect([initCode, code]).toEqual([ExitCode.success, ExitCode.success]);
    expect(printed).not.toMatch(/^error /m);
    // Of the document it says only which values Go's own tests cannot send yet; all else is about the config.
    const aboutDocument = [...printed.matchAll(/^(?:warning|note) (\S+) openapi\.json/gm)];
    expect(new Set(aboutDocument.map(([, code]) => code))).toEqual(new Set(['Test/ValueOmitted']));
  });
});
