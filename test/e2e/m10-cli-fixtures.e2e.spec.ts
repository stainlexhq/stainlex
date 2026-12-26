import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';
import { GoSurface } from '../../packages/targets/go/src/enums/go-surface.enum.js';
import { requireGoModuleCache } from '../../tools/seed-go-modules.mjs';
import { buildTreeManifest } from '../support/tree-manifest.mjs';
import { repositoryRoot, resolveSuiteScratchRoot } from './e2e-support.js';
import {
  buildCliProject,
  compileWrittenCli,
  listWrittenCommands,
  runAgainstMockServer,
  cliBuildTimeoutMs,
  cliFixtures,
  stageCliProject,
} from './m10-cli-support.js';

/**
 * M10 tasks 825 and 824 (F30): `stainlex build` writes the command-line tool of three real specs, on both Go
 * surfaces, from a config that says no more than `cli: {}`. The build runs its own checks on the Go SDK and on the
 * CLI: `go build`, `go vet` and `go test`, whose generated tests call Prism serving the spec. It is offline, from the
 * seeded Go module cache (`pnpm seed:go`).
 */

const scratchRoot = resolveSuiteScratchRoot('m10-cli-fixtures');

/** The check of a generated SDK for identifiers of the hosted service (P8). */
const hostedNamesCheck = join(repositoryRoot, 'tools/check-no-hosted-stainless.mjs');

/** Compares two manifests of built trees, file by file (P3). */
const determinismCompare = join(repositoryRoot, 'tools/compare-determinism.mjs');

const cases = cliFixtures.flatMap((fixture) =>
  [GoSurface.v1, GoSurface.v2].map((surface) => ({ fixture, surface, name: fixture.name })),
);

describe('the CLI of three real specs (M10 task 825)', () => {
  beforeAll(() => {
    requireGoModuleCache(repositoryRoot);
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it.each(cases)(
    'builds, vets and tests the $name CLI over the $surface Go SDK',
    async ({ fixture, surface }) => {
      const directory = join(scratchRoot, `${fixture.name}-${surface}`);
      const v1Commands = surface === GoSurface.v1 ? fixture.v1Commands : undefined;
      const isSkipping = v1Commands !== undefined;
      const commands = v1Commands ?? fixture.commands;
      stageCliProject(fixture, surface, directory);

      const { outcome, result } = await buildCliProject(
        directory,
        isSkipping ? ['--skip-unsupported'] : [],
      );

      expect(
        result.diagnostics.filter(({ severity }) => severity === DiagnosticSeverity.error),
      ).toEqual([]);
      expect(outcome.exitCode, outcome.stderr).toBe(0);
      expect(result.writtenTargets.map(({ target }) => target)).toEqual(['go', 'cli']);
      expect(result.failedTargets).toEqual([]);
      expect(result.skipped.length > 0).toBe(isSkipping);
      // A CLI "written but not checked" is only a Warning.
      expect(result.diagnostics.filter(({ code }) => code.startsWith('Toolchain/'))).toEqual([]);

      const cliDirectory = join(directory, 'out/cli');
      // The CLI has every method's command, less those of the methods the Go SDK leaves out.
      expect(listWrittenCommands(cliDirectory)).toEqual([...commands].sort());
      const hostedNames = spawnSync(
        process.execPath,
        [hostedNamesCheck, '--root', cliDirectory, '--sdk-output'],
        { encoding: 'utf8' },
      );
      expect(hostedNames.status, hostedNames.stdout).toBe(0);

      const binary = await compileWrittenCli(directory);
      const calls = fixture.calls.filter(({ args }) =>
        commands.includes(args.slice(0, 2).join(' ')),
      );
      const runs = await runAgainstMockServer(
        binary,
        directory,
        calls.map(({ args, input }) => ({ args: [...fixture.credentials, ...args], input })),
      );
      expect(calls.length).toBeGreaterThan(1);
      expect(runs.map(({ status, stderr }) => ({ status, stderr }))).toEqual(
        calls.map(() => ({ status: 0, stderr: '' })),
      );
    },
    cliBuildTimeoutMs,
  );

  it(
    'writes the same bytes twice (M10 task 824)',
    async () => {
      const [fixture] = cliFixtures.filter(({ name }) => name === 'honcho');
      if (fixture === undefined) {
        throw new Error('there is no honcho fixture');
      }
      const manifests: string[] = [];
      // Another folder, at a later time.
      for (const directoryName of ['honcho-v2', 'honcho-v2-again']) {
        const directory = join(scratchRoot, directoryName);
        if (!existsSync(directory)) {
          stageCliProject(fixture, GoSurface.v2, directory);
          const { result } = await buildCliProject(directory, ['--skip-tests']);
          expect(result.failedTargets).toEqual([]);
        }
        const manifestPath = join(scratchRoot, `${directoryName}.json`);
        const fixtures = { 'cli/honcho': buildTreeManifest(join(directory, 'out/cli')) };
        writeFileSync(manifestPath, JSON.stringify({ fixtures }));
        manifests.push(manifestPath);
      }

      const comparison = spawnSync(process.execPath, [determinismCompare, ...manifests], {
        encoding: 'utf8',
      });
      expect(comparison.status, comparison.stderr).toBe(0);
    },
    cliBuildTimeoutMs,
  );
});
