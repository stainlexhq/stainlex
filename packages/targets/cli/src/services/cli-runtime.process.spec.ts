import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { compareOrdinal } from '@stainlex/sdk-model';
import type { IGoModuleRequirement, IGoModuleSum } from '@stainlex/target-go/naming';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { runGoOffline } from '../../../go/test/go-process.js';
import { cliModuleRequirements } from '../constants/cli-module-requirements.constant.js';
import { cliModuleSums } from '../constants/cli-module-sums.constant.js';
import {
  cliRuntimeTestRequirements,
  cliRuntimeTestSums,
} from '../test-support/cli-runtime-test-modules.spec-support.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const runtimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));
const toolchain = new ToolchainService(new EnvService());

/** Makes Go fail rather than complete `go.mod` or `go.sum`, which proves the constants are whole. */
const readOnlyModules = { GOFLAGS: '-mod=readonly' };

/** The scratch module the runtime is tested in; the generated CLI's module path replaces it (803). */
const scratchModulePath = 'stainlex.invalid/cli';

/** The Go SDK's module in the runtime's imports; the generated SDK's module path replaces it (803). */
const sdkModulePath = 'stainlex.invalid/runtime';

/** What stands in for the SDK's `option` package. */
const sdkStubDirectory = fileURLToPath(new URL('../../test/sdk-stub/', import.meta.url));

/** What the generated files of package `cmd` give the runtime: the client's name, version, options and credentials. */
const commandStubPath = fileURLToPath(new URL('../../test/command-stub.go.txt', import.meta.url));

/** What the logs of the four targets show of a secret, which the debug log's Go tests read. */
const logSecretCasesPath = join(repositoryRoot, 'test/fixtures/log-secrets/cases.json');

/** A CLI that links every module a generated one does, and its test on a silent terminal (R55). */
const startupProbeDirectory = fileURLToPath(new URL('../../test/startup-probe/', import.meta.url));

/**
 * Renders a scratch module's `go.mod` as `go mod tidy` does, at the pins' `go 1.25`
 * (courier-cli `go.mod:3`).
 *
 * @param requirements - the third-party modules.
 * @returns the file's text.
 */
function renderGoMod(requirements: readonly IGoModuleRequirement[]): string {
  const sdkRequirement = { path: sdkModulePath, version: 'v0.0.0', isIndirect: false };
  const all = [...requirements, sdkRequirement].sort((left, right) =>
    compareOrdinal(left.path, right.path),
  );
  const toBlock = (isIndirectBlock: boolean): string =>
    all
      .filter(({ isIndirect }) => isIndirect === isIndirectBlock)
      .map(({ path, version }) => `\t${path} ${version}${isIndirectBlock ? ' // indirect' : ''}\n`)
      .join('');
  return `module ${scratchModulePath}\n\ngo 1.25\n\nrequire (\n${toBlock(false)})\n\nrequire (\n${toBlock(true)})\n\nreplace ${sdkModulePath} => ./sdk-stub\n`;
}

/**
 * Renders a scratch module's `go.sum`.
 *
 * @param sums - the module sums.
 * @returns the file's text.
 */
function renderGoSum(sums: readonly IGoModuleSum[]): string {
  return sums
    .flatMap(({ path, version, sourceHash, goModHash }) => [
      ...(sourceHash === null ? [] : [`${path} ${version} ${sourceHash}`]),
      `${path} ${version}/go.mod ${goModHash}`,
    ])
    .map((line) => `${line}\n`)
    .join('');
}

/**
 * Writes the runtime as a module that compiles.
 *
 * @param directory - an empty directory.
 * @param hasTests - whether to keep the Go tests, and to add the modules only they need. Without them the
 *   module holds what a generated CLI holds.
 */
function writeRuntimeModule(directory: string, hasTests: boolean): void {
  const filter = (path: string): boolean => hasTests || !path.endsWith('_test.go');
  cpSync(runtimeDirectory, directory, { recursive: true, filter });
  cpSync(startupProbeDirectory, join(directory, 'cmd/startup-probe'), { recursive: true, filter });
  cpSync(sdkStubDirectory, join(directory, 'sdk-stub'), { recursive: true });
  cpSync(commandStubPath, join(directory, 'pkg/cmd/stub.go'));
  if (hasTests) {
    cpSync(
      logSecretCasesPath,
      join(directory, 'internal/debugmiddleware/testdata/log-secrets.json'),
    );
  }
  const testRequirements = hasTests ? cliRuntimeTestRequirements : [];
  const testSums = hasTests ? cliRuntimeTestSums : [];
  writeFileSync(
    join(directory, 'go.mod'),
    renderGoMod([...cliModuleRequirements, ...testRequirements]),
  );
  writeFileSync(join(directory, 'go.sum'), renderGoSum([...cliModuleSums, ...testSums]));
}

describe('the CLI runtime, compiled and tested offline (M10 tasks 796 to 801, ruling R55)', () => {
  let moduleDirectory: string;

  beforeAll(() => {
    requireGoModuleCache(repositoryRoot);
    moduleDirectory = mkdtempSync(join(tmpdir(), 'stainlex-cli-runtime-'));
    writeRuntimeModule(moduleDirectory, true);
  });

  afterAll(() => {
    rmSync(moduleDirectory, { recursive: true, force: true });
  });

  it('is gofmt-canonical, tests included', () => {
    expect(listUnformattedGoFiles(toolchain, moduleDirectory)).toEqual([]);
  });

  it('requires exactly the modules go mod tidy keeps for what ships', async () => {
    const shippedDirectory = mkdtempSync(join(tmpdir(), 'stainlex-cli-tidy-'));
    try {
      writeRuntimeModule(shippedDirectory, false);

      // With `-diff`, tidy prints what it would change, and fails when it would change anything.
      expect(await runGoOffline(shippedDirectory, ['mod', 'tidy', '-diff'])).toBe('');
    } finally {
      rmSync(shippedDirectory, { recursive: true, force: true });
    }
  });

  it(
    'passes go vet with the constant go.mod and go.sum, read-only',
    async () => {
      await runGoOffline(moduleDirectory, ['vet', './...'], readOnlyModules);
    },
    goColdBuildTimeoutMs,
  );

  it(
    'compiles for Windows, macOS and Linux, tests included',
    async () => {
      for (const GOOS of ['windows', 'darwin', 'linux']) {
        await runGoOffline(moduleDirectory, ['vet', './...'], { ...readOnlyModules, GOOS });
      }
    },
    goColdBuildTimeoutMs,
  );

  it(
    'passes its Go tests with the constant go.mod and go.sum, read-only',
    async () => {
      const output = await runGoOffline(
        moduleDirectory,
        ['test', '-count=1', './...'],
        readOnlyModules,
      ).catch((error: unknown) => {
        // Its output says which test failed, which the exit code alone does not.
        const { stdout } = error as { stdout: string };
        throw new Error(`the runtime's tests failed: ${stdout}`, { cause: error });
      });

      for (const runtimePackage of [
        'internal/requestflag',
        'internal/apiquery',
        'internal/apiform',
        'internal/binaryparam',
        'internal/debugmiddleware',
        'internal/autocomplete',
        'internal/jsonview',
        'pkg/cmd',
      ]) {
        expect(output).toMatch(
          new RegExp(`^ok\\s+${scratchModulePath}/${runtimePackage}\\s`, 'mu'),
        );
      }
    },
    goColdBuildTimeoutMs,
  );
});
