import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { runGoOffline } from '../../../go/test/go-process.js';
import { cliModuleRequirements } from '../constants/cli-module-requirements.constant.js';
import { cliModuleSums } from '../constants/cli-module-sums.constant.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const runtimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));
const toolchain = new ToolchainService(new EnvService());

/** Makes Go fail rather than complete `go.mod` or `go.sum`, which proves the constants are whole. */
const readOnlyModules = { GOFLAGS: '-mod=readonly' };

/** The scratch module the runtime is tested in; the generated CLI's module path replaces it (803). */
const scratchModulePath = 'stainlex.invalid/cli';

/**
 * Renders the scratch module's `go.mod` from the CLI's requirements, at the pins' `go 1.25`
 * (courier-cli `go.mod:3`).
 *
 * @returns the file's text.
 */
function renderGoMod(): string {
  const requirements = cliModuleRequirements
    .map(
      ({ path, version, isIndirect }) => `\t${path} ${version}${isIndirect ? ' // indirect' : ''}`,
    )
    .join('\n');
  return `module ${scratchModulePath}\n\ngo 1.25\n\nrequire (\n${requirements}\n)\n`;
}

/**
 * Renders the scratch module's `go.sum` from the CLI's module sums.
 *
 * @returns the file's text.
 */
function renderGoSum(): string {
  return cliModuleSums
    .flatMap(({ path, version, sourceHash, goModHash }) => [
      ...(sourceHash === null ? [] : [`${path} ${version} ${sourceHash}`]),
      `${path} ${version}/go.mod ${goModHash}`,
    ])
    .map((line) => `${line}\n`)
    .join('');
}

describe('the CLI runtime, compiled and tested offline (M10 tasks 796 and 797)', () => {
  let moduleDirectory: string;

  beforeAll(() => {
    requireGoModuleCache(repositoryRoot);
    moduleDirectory = mkdtempSync(join(tmpdir(), 'stainlex-cli-runtime-'));
    cpSync(runtimeDirectory, moduleDirectory, { recursive: true });
    writeFileSync(join(moduleDirectory, 'go.mod'), renderGoMod());
    writeFileSync(join(moduleDirectory, 'go.sum'), renderGoSum());
  });

  afterAll(() => {
    rmSync(moduleDirectory, { recursive: true, force: true });
  });

  it('is gofmt-canonical, tests included', () => {
    expect(listUnformattedGoFiles(toolchain, moduleDirectory)).toEqual([]);
  });

  it(
    'passes go vet with the constant go.mod and go.sum, read-only',
    async () => {
      await runGoOffline(moduleDirectory, ['vet', './...'], readOnlyModules);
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
      );

      for (const runtimePackage of [
        'requestflag',
        'apiquery',
        'apiform',
        'binaryparam',
        'debugmiddleware',
      ]) {
        expect(output).toMatch(
          new RegExp(`^ok\\s+${scratchModulePath}/internal/${runtimePackage}\\s`, 'mu'),
        );
      }
    },
    goColdBuildTimeoutMs,
  );
});
