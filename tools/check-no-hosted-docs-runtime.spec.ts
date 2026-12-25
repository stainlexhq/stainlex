import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const checker = fileURLToPath(new URL('./check-no-hosted-stainless.mjs', import.meta.url));
const docsRuntime = fileURLToPath(new URL('../packages/targets/docs/runtime/', import.meta.url));

/**
 * The docs runtime is copied byte for byte into a user's site, so it is scanned as SDK output with
 * the one hosted-identifier list (M8 task 726, M20 task 1558).
 */
describe('the docs runtime passes the hosted-identifier guard', () => {
  let siteDirectory = '';

  beforeEach(() => {
    siteDirectory = mkdtempSync(join(tmpdir(), 'stainlex-docs-runtime-guard-'));
    cpSync(docsRuntime, siteDirectory, { recursive: true });
  });

  afterEach(() => {
    rmSync(siteDirectory, { recursive: true, force: true });
  });

  /**
   * Runs the guard over a copy of the runtime, as it lands in a site.
   *
   * @returns its exit code and its stdout.
   */
  function scanRuntime(): { status: number | null; stdout: string } {
    const { status, stdout } = spawnSync(
      process.execPath,
      [checker, '--root', siteDirectory, '--sdk-output'],
      { encoding: 'utf8' },
    );
    return { status, stdout };
  }

  it('names no @stainless package or hosted host', () => {
    const { status, stdout } = scanRuntime();

    expect(stdout).toContain('No hosted-Stainless identifiers');
    expect(status).toBe(0);
  });

  it('fails when a runtime file imports the closed docs package', () => {
    writeFileSync(join(siteDirectory, 'leak.ts'), "import '@stainless-api/docs';\n");

    const { status, stdout } = scanRuntime();

    expect(status).toBe(1);
    expect(stdout).toContain("leak.ts: contains '@stainless-api/docs'");
  });
});
