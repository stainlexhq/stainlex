import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';
import { requireGoModuleCache } from '../../tools/seed-go-modules.mjs';
import {
  copyFixture,
  type ICliRun,
  repositoryRoot,
  resolveSuiteScratchRoot,
  runJson,
  testTimeoutMs,
} from './e2e-support.js';

/**
 * M18 task 1426 (F23, ruling R37): Honcho, the vendored real-world spec and config, builds in Go
 * with no `--skip-unsupported`. The fixture's config has no Go target, so one is staged here with
 * `enable_v2: true`: the v2 surface is the one Honcho's Go SDK is (`honcho-go`), and it needs none of
 * the v1-only shapes, which M18 does not write (ruling R37).
 *
 * `build` runs the target's own checks, `go build`, `go vet` and `go test`, so exit 0 with no
 * `Unsupported/NotYetWritten` finding and no failed or skipped target means the written SDK passes them. The
 * run is offline, from the seeded Go module cache (`pnpm seed:go`).
 */

const fixtureDirectory = join(repositoryRoot, 'test/fixtures/openapi/honcho');
const scratchRoot = resolveSuiteScratchRoot('m18-honcho-go');
const configAnchor = '\nsettings:\n';
const goTarget =
  '  go:\n    package_name: honcho\n    production_repo: honcho-go\n    options:\n      enable_v2: true\n';

describe('Honcho builds in Go without --skip-unsupported (M18 task 1426)', () => {
  let run: ICliRun;

  beforeAll(async () => {
    requireGoModuleCache(repositoryRoot);
    const directory = copyFixture(fixtureDirectory, scratchRoot);
    // The fixture is Honcho's own project, so its config keeps Stainless's name there.
    renameSync(join(directory, 'stainless.yml'), join(directory, 'stainlex.yml'));
    const config = readFileSync(join(directory, 'stainlex.yml'), 'utf8');
    expect(config.split(configAnchor)).toHaveLength(2);
    writeFileSync(
      join(directory, 'stainlex.yml'),
      config.replace(configAnchor, `\n${goTarget}${configAnchor.slice(1)}`),
    );
    mkdirSync(join(directory, '.stainlex'), { recursive: true });
    writeFileSync(
      join(directory, '.stainlex/workspace.json'),
      JSON.stringify({
        openapi_spec: '../openapi.json',
        stainless_config: '../stainlex.yml',
        targets: { go: { output_path: '../out/go' } },
      }),
    );
    run = await runJson(directory, ['build', '--target', 'go', '--offline']);
  }, testTimeoutMs);

  it('exits 0 with no finding of severity error', () => {
    expect(run.outcome.exitCode, run.outcome.stdout).toBe(0);
    expect(run.result.isFailing).toBe(false);
    expect(
      run.result.diagnostics.filter(({ severity }) => severity === DiagnosticSeverity.error),
    ).toEqual([]);
  });

  it('refuses nothing: no Unsupported/NotYetWritten finding and no failed or skipped target', () => {
    expect(
      run.result.diagnostics.filter(({ code }) => code === 'Unsupported/NotYetWritten'),
    ).toEqual([]);
    expect(run.result.failedTargets).toEqual([]);
    expect(run.result.skipped).toEqual([]);
  });

  it('writes the Go SDK, whose go build, vet and test the build ran offline', () => {
    expect(run.result.writtenTargets.map(({ target }) => target)).toEqual(['go']);
    expect(
      run.result.diagnostics.filter(({ code }) => /^(Linter|Test)CommandError$/u.test(code)),
    ).toEqual([]);
  });
});
