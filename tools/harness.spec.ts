import { existsSync, readdirSync } from 'node:fs';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import { listDeterminismFixtures } from '../test/support/determinism-fixtures.mts';
import { replaceOnce } from '../test/support/replace-once.mjs';
import type { IPackageManifest } from './interfaces/package-manifest.interface.ts';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const fixturesRoot = join(repositoryRoot, 'test', 'fixtures', 'harness');
const temporaryRoots: string[] = [];

/**
 * Runs one of the harness checkers as the gate does, in its own process.
 *
 * A process rather than an import, because the contract under test is the exit code and the text
 * a developer reads, and both belong to the script as a whole.
 *
 * @param checker file name under `tools/`
 * @param root directory the checker scans, passed as `--root`
 * @param extraArguments further flags, such as `--check`
 * @returns the finished process, with stdout and stderr as strings
 */
function runChecker(
  checker: string,
  root: string,
  ...extraArguments: string[]
): SpawnSyncReturns<string> {
  return spawnSync(
    process.execPath,
    [join(repositoryRoot, 'tools', checker), '--root', root, ...extraArguments],
    { encoding: 'utf8' },
  );
}

/**
 * Builds a throwaway repository containing exactly one file.
 *
 * @param relativePath where the file lives, POSIX-separated, relative to the new root
 * @param content what the file holds
 * @returns the new repository root
 */
async function createRepositoryWith(relativePath: string, content: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'stainlex-harness-'));
  temporaryRoots.push(root);
  const file = join(root, ...relativePath.split('/'));
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, content);
  return root;
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true })));
});

describe('check-file-placement', () => {
  it('flags a service outside services/', () => {
    const run = runChecker('check-file-placement.mjs', join(fixturesRoot, 'misplaced'));

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      'packages/demo/src/demo.service.ts: *.service.ts belongs in services/',
    );
  });

  it('skips runtime/ trees', async () => {
    const root = await createRepositoryWith(
      'packages/targets/x/runtime/src/core/error.ts',
      'export class StainlessError extends Error {}\n',
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('flags an interface outside interfaces/', async () => {
    const root = await createRepositoryWith('packages/demo/src/i-thing.ts', 'export {};\n');

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('packages/demo/src/i-thing.ts: i-*.ts belongs in interfaces/');
  });

  it('flags a module file that is not at the package root', async () => {
    const root = await createRepositoryWith(
      'packages/demo/src/services/demo.module.ts',
      'export {};\n',
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "packages/demo/src/services/demo.module.ts: *.module.ts belongs in the package's src/ root",
    );
  });

  it.each([
    'system.clock.ts',
    'crypto.random.ts',
    'prettier.formatter.ts',
    'node.file-system.ts',
    'node.remote-document-fetcher.ts',
    'node.scripted-server.ts',
    'typescript.conformance-driver.ts',
    'child-process.driver-runner.ts',
    'typescript.language-profile.ts',
    'acme-fixture.spec-support.ts',
  ])('accepts %s in services/ and flags it anywhere else', async (fileName) => {
    const placed = await createRepositoryWith(
      `packages/demo/src/services/${fileName}`,
      'export {};\n',
    );
    const misplaced = await createRepositoryWith(`packages/demo/src/${fileName}`, 'export {};\n');

    const run = runChecker('check-file-placement.mjs', misplaced);

    expect(runChecker('check-file-placement.mjs', placed).status).toBe(0);
    expect(run.status).toBe(1);
    expect(run.stdout).toContain(`packages/demo/src/${fileName}: *.`);
    expect(run.stdout).toContain('belongs in services/');
  });

  it('accepts a service in services/', async () => {
    const root = await createRepositoryWith(
      'apps/cli/src/services/demo.service.ts',
      'export {};\n',
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('the placement checker ignores .ts files under packages/conformance/{scenarios,fixtures,.fixtures}/', async () => {
    const root = await createRepositoryWith(
      'packages/conformance/scenarios/harness/i-helper.ts',
      'export {};\n',
    );
    for (const path of [
      'packages/conformance/fixtures/basic/src/demo.service.ts',
      'packages/conformance/.fixtures/basic/sdk/src/i-client.ts',
    ]) {
      const file = join(root, ...path.split('/'));
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, 'export {};\n');
    }

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('flags a target writer importing generator code', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/src/services/typescript.writer.ts',
      "import { loadConfig } from '@stainlex/config';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "packages/targets/typescript/src/services/typescript.writer.ts: a target may import only @stainlex/sdk-model, @stainlex/writer-kit of the stainlex packages, not '@stainlex/config'",
    );
  });

  it('flags a target importing a subpath of a disallowed stainlex package', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/src/services/typescript.writer.ts',
      "import { x } from '@stainlex/openapi/dist/index.js';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain("not '@stainlex/openapi/dist/index.js'");
  });

  it('lets a target import a third-party package such as prettier', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/src/services/prettier.formatter.ts',
      "import { format } from 'prettier';\n",
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('lets a target import its allowed packages, built-ins and its own files', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/src/services/typescript.writer.ts',
      [
        "import type { ISdkModel } from '@stainlex/sdk-model';",
        "import { join } from 'node:path';",
        "import { readFile } from 'fs/promises';",
        "import { WriterKit } from '@stainlex/writer-kit';",
        "export * from '../interfaces/i-thing';",
        '',
      ].join('\n'),
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('flags a runtime file importing generator code', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/runtime/src/core/error.ts',
      "import type { ISdkModel } from '@stainlex/sdk-model';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "packages/targets/typescript/runtime/src/core/error.ts: a runtime file may not import generator code, not '@stainlex/sdk-model'",
    );
  });

  it('lets a runtime file import its own files and third-party packages', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/runtime/src/client.ts',
      [
        "import { StainlessError } from './core/error';",
        "import { fetch } from 'undici';",
        '',
      ].join('\n'),
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('flags a runtime file reaching outside runtime/ by a relative import', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/runtime/src/client.ts',
      "import { writeSdk } from '../../src/services/typescript.writer';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "client.ts: a runtime file may not import outside its own runtime/ tree, not '../../src/services/typescript.writer'",
    );
  });

  it('lets a runtime test import the runtime source beside it, and flags one reaching outside runtime/', async () => {
    const allowed = await createRepositoryWith(
      'packages/targets/typescript/runtime/tests/index.test.ts',
      "import StainlexClient from '../src/client';\n",
    );
    const refused = await createRepositoryWith(
      'packages/targets/typescript/runtime/tests/index.test.ts',
      "import { writeSdk } from '../../src/services/typescript.writer';\n",
    );

    expect(runChecker('check-file-placement.mjs', allowed).status).toBe(0);
    const run = runChecker('check-file-placement.mjs', refused);
    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "index.test.ts: a runtime file may not import outside its own runtime/ tree, not '../../src/services/typescript.writer'",
    );
  });

  it('the placement checker refuses @stainlex/sdk-model in conformance/src/', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/conformance/src/call-runner.ts',
      "import type { ISdkModel } from '@stainlex/sdk-model';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "packages/targets/typescript/conformance/src/call-runner.ts: a conformance file may not import generator code, not '@stainlex/sdk-model'",
    );
  });

  it('flags a conformance file reaching outside conformance/ by a relative import', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/conformance/src/driver.ts',
      "import { APIError } from '../../runtime/src/core/error';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "driver.ts: a conformance file may not import outside its own conformance/ tree, not '../../runtime/src/core/error'",
    );
  });

  it('exempts a conformance spec, as under src/', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/conformance/src/error-kind.spec.ts',
      "import { APIError } from '../../runtime/src/core/error';\n",
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('flags a target reaching outside its own package by a relative import', async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/src/services/typescript.writer.ts',
      "import { x } from '../../../../core/src/x';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "typescript.writer.ts: a target may not import outside its own package, not '../../../../core/src/x'",
    );
  });

  it('flags artefacts importing a target package, in production code and in a spec', async () => {
    const production = await createRepositoryWith(
      'packages/artefacts/src/services/api-md-file.service.ts',
      "import { ResourceLayoutService } from '@stainlex/target-typescript';\n",
    );
    const spec = await createRepositoryWith(
      'packages/artefacts/src/services/api-md-file.service.spec.ts',
      "import { createTypescriptModule } from '@stainlex/target-typescript';\n",
    );

    const productionRun = runChecker('check-file-placement.mjs', production);
    const specRun = runChecker('check-file-placement.mjs', spec);

    expect(productionRun.status).toBe(1);
    expect(productionRun.stdout).toContain(
      "packages/artefacts/src/services/api-md-file.service.ts: artefacts may not import a target package, not '@stainlex/target-typescript'",
    );
    expect(specRun.status).toBe(1);
    expect(specRun.stdout).toContain(
      "api-md-file.service.spec.ts: artefacts may not import a target package, not '@stainlex/target-typescript'",
    );
  });

  it('flags artefacts production code reaching into a target by a relative import', async () => {
    const root = await createRepositoryWith(
      'packages/artefacts/src/services/api-md-file.service.ts',
      "import { x } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "api-md-file.service.ts: artefacts may reach a target only from a spec, through its test support, not '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js'",
    );
  });

  it("lets an artefacts spec build a target through its test support, and flags one reaching the target's source", async () => {
    const allowed = await createRepositoryWith(
      'packages/artefacts/src/services/api-md-file.service.spec.ts',
      "import { createTypeScriptWriter } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';\n",
    );
    const refused = await createRepositoryWith(
      'packages/artefacts/src/services/api-md-file.service.spec.ts',
      "import { createTypescriptModule } from '../../../targets/typescript/src/typescript.module.js';\n",
    );

    expect(runChecker('check-file-placement.mjs', allowed).status).toBe(0);
    const run = runChecker('check-file-placement.mjs', refused);
    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "api-md-file.service.spec.ts: artefacts may reach a target only from a spec, through its test support, not '../../../targets/typescript/src/typescript.module.js'",
    );
  });

  it("exempts a target's test support from the target rules, as a spec is", async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/src/test-support/sdk-pipeline.spec-support.ts',
      "import { createConfigModule } from '@stainlex/config';\n",
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it("flags a file in a target's test support that is not a *.spec-support.ts", async () => {
    const root = await createRepositoryWith(
      'packages/targets/typescript/src/test-support/sdk-pipeline.ts',
      "import { createConfigModule } from '@stainlex/config';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "packages/targets/typescript/src/test-support/sdk-pipeline.ts: a target's src/test-support/ holds only *.spec-support.ts files",
    );
  });

  it('accepts node.http-requester.ts in services/', async () => {
    const root = await createRepositoryWith(
      'packages/monitor/src/services/node.http-requester.ts',
      "import { request } from 'node:http';\n",
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('flags a monitor adapter outside services/', async () => {
    const root = await createRepositoryWith(
      'packages/monitor/src/node.timer.ts',
      'export const timer = 1;\n',
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      'packages/monitor/src/node.timer.ts: *.timer.ts belongs in services/',
    );
  });

  it('accepts s3.monitor-state-store.ts in services/', async () => {
    const root = await createRepositoryWith(
      'packages/monitor-runners/src/services/s3.monitor-state-store.ts',
      'export const store = 1;\n',
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('accepts process.runner-environment.ts in services/, and flags one outside it', async () => {
    const placed = await createRepositoryWith(
      'packages/monitor-runners/src/services/process.runner-environment.ts',
      'export const environment = 1;\n',
    );
    const misplaced = await createRepositoryWith(
      'packages/monitor-runners/src/process.runner-environment.ts',
      'export const environment = 1;\n',
    );

    const run = runChecker('check-file-placement.mjs', misplaced);

    expect(runChecker('check-file-placement.mjs', placed).status).toBe(0);
    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      'packages/monitor-runners/src/process.runner-environment.ts: *.runner-environment.ts belongs in services/',
    );
  });

  it('refuses a sandbox file importing @stainlex/config', async () => {
    const root = await createRepositoryWith(
      'packages/monitor/sandbox/prelude.ts',
      "import { loadConfig } from '@stainlex/config';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "packages/monitor/sandbox/prelude.ts: a sandbox file may not import generator code, not '@stainlex/config'",
    );
  });

  it('accepts a spec-support file in packages/monitor/src/test-support', async () => {
    const root = await createRepositoryWith(
      'packages/monitor/src/test-support/monitor.spec-support.ts',
      "import { createConfigModule } from '@stainlex/config';\n",
    );

    expect(runChecker('check-file-placement.mjs', root).status).toBe(0);
  });

  it('refuses any other file there', async () => {
    const root = await createRepositoryWith(
      'packages/monitor/src/test-support/fake-clock.ts',
      'export const clock = 1;\n',
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "packages/monitor/src/test-support/fake-clock.ts: a target's src/test-support/ holds only *.spec-support.ts files",
    );
  });

  it("flags a target's production code importing its test support, and lets its specs and spec support import it", async () => {
    const production = await createRepositoryWith(
      'packages/targets/typescript/src/services/typescript.writer.ts',
      "import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';\n",
    );
    const spec = await createRepositoryWith(
      'packages/targets/typescript/src/services/typescript.writer.spec.ts',
      "import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';\n",
    );
    const specSupport = await createRepositoryWith(
      'packages/targets/typescript/src/services/test-value.spec-support.ts',
      "import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';\n",
    );

    const run = runChecker('check-file-placement.mjs', production);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "typescript.writer.ts: a target's production code may not import its test support, not '../test-support/typescript-compile.spec-support.js'",
    );
    expect(runChecker('check-file-placement.mjs', spec).status).toBe(0);
    expect(runChecker('check-file-placement.mjs', specSupport).status).toBe(0);
  });

  it("flags an artefacts spec importing a target's *.spec-support.ts outside its test support", async () => {
    const root = await createRepositoryWith(
      'packages/artefacts/src/services/readme-spread-body.spec.ts',
      "import { compileStrictly } from '../../../targets/typescript/src/services/typescript-compile.spec-support.js';\n",
    );

    const run = runChecker('check-file-placement.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      "readme-spread-body.spec.ts: artefacts may reach a target only from a spec, through its test support, not '../../../targets/typescript/src/services/typescript-compile.spec-support.js'",
    );
  });
});

describe('check-no-hosted-stainless', () => {
  it('flags pkg.stainless.com', () => {
    const run = runChecker('check-no-hosted-stainless.mjs', join(fixturesRoot, 'hosted'));

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('leak.service.ts');
    expect(run.stdout).toContain('pkg.stainless.com');
  });

  it('allows X-Stainless-Lang', async () => {
    const root = await createRepositoryWith(
      'packages/demo/src/headers.constant.ts',
      "export const header = 'X-Stainless-Lang';\n",
    );

    expect(runChecker('check-no-hosted-stainless.mjs', root).status).toBe(0);
  });

  it('skips the SDKs built into packages/conformance/.fixtures/', async () => {
    const root = await createRepositoryWith(
      'packages/conformance/.fixtures/basic/sdk/src/client.ts',
      "export const registry = 'https://pkg.stainless.com/acme';\n",
    );

    expect(runChecker('check-no-hosted-stainless.mjs', root).status).toBe(0);
  });

  it('scans the whole tree of a generated SDK with --sdk-output', async () => {
    const root = await createRepositoryWith(
      'src/client.ts',
      "export const registry = 'https://pkg.stainless.com/acme';\n",
    );

    expect(runChecker('check-no-hosted-stainless.mjs', root).status).toBe(0);
    const run = runChecker('check-no-hosted-stainless.mjs', root, '--sdk-output');
    expect(run.status).toBe(1);
    expect(run.stdout).toContain("src/client.ts: contains 'pkg.stainless.com'");
  });

  it.each(['stainless-sdks', 'STAINLESS_API_KEY', 'stainless-app[bot]'])(
    'flags %s case-insensitively',
    async (identifier) => {
      const root = await createRepositoryWith(
        'apps/cli/src/demo.ts',
        `export const value = '${identifier.toUpperCase()}';\n`,
      );

      const run = runChecker('check-no-hosted-stainless.mjs', root);

      expect(run.status).toBe(1);
      expect(run.stdout).toContain(`apps/cli/src/demo.ts: contains '${identifier.toLowerCase()}'`);
    },
  );
});

describe('check-no-hosted-stainless allow-list', () => {
  const allowedPath = 'packages/config/src/constants/hosted-stainless-identifiers.constant.ts';
  const leak = "export const registry = 'https://pkg.stainless.com/acme';\n";

  it('passes the allowed constants file', async () => {
    const root = await createRepositoryWith(allowedPath, leak);

    expect(runChecker('check-no-hosted-stainless.mjs', root).status).toBe(0);
  });

  it('flags the same identifier in any other file', async () => {
    const root = await createRepositoryWith(
      'packages/config/src/constants/other.constant.ts',
      leak,
    );

    const run = runChecker('check-no-hosted-stainless.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain("other.constant.ts: contains 'pkg.stainless.com'");
  });

  it('fails when two packages each hold the allowed file, naming both', async () => {
    const root = await createRepositoryWith(allowedPath, leak);
    const secondPath = join(root, 'packages', 'other', 'src', 'constants');
    await mkdir(secondPath, { recursive: true });
    await writeFile(join(secondPath, 'hosted-stainless-identifiers.constant.ts'), leak);

    const run = runChecker('check-no-hosted-stainless.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(allowedPath);
    expect(run.stdout).toContain(
      'packages/other/src/constants/hosted-stainless-identifiers.constant.ts',
    );
  });

  it.each([
    'packages/targets/typescript/src/constants/hosted-stainless-identifiers.constant.ts',
    'packages/config/src/hosted-stainless-identifiers.constant.ts',
  ])('flags a file with the allowed name at a different path: %s', async (path) => {
    const root = await createRepositoryWith(path, leak);

    expect(runChecker('check-no-hosted-stainless.mjs', root).status).toBe(1);
  });

  it('does not exempt the allowed name when scanning generated output', async () => {
    const root = await createRepositoryWith(allowedPath, leak);

    expect(runChecker('check-no-hosted-stainless.mjs', root, '--sdk-output').status).toBe(1);
  });
});

describe('the hosted-identifiers constants file in this repository', () => {
  it('finds exactly one hosted-identifiers file, under packages/repo', () => {
    const packagesRoot = join(repositoryRoot, 'packages');
    const found = readdirSync(packagesRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map(
        (entry) => `packages/${entry.name}/src/constants/hosted-stainless-identifiers.constant.ts`,
      )
      .filter((path) => existsSync(join(repositoryRoot, path)));

    expect(found).toEqual(['packages/repo/src/constants/hosted-stainless-identifiers.constant.ts']);
  });
});

describe('generate-key-ownership', () => {
  const constantPath = 'packages/config/src/constants/key-ownership.constant.ts';
  const featurePage = [
    '---',
    'id: F13',
    'phase: 1',
    'stainless_keys: [pagination, "pagination[].name", x-stainless-pagination-property]',
    '---',
    '',
  ].join('\n');

  it('fails --check when the constant is missing or stale, and passes once regenerated', async () => {
    const root = await createRepositoryWith('wiki/02-spec/f13-pagination.md', featurePage);

    const staleRun = runChecker('generate-key-ownership.mjs', root, '--check');
    expect(staleRun.status).toBe(1);
    expect(staleRun.stdout).toContain(`${constantPath}: stale against wiki/02-spec front-matter`);

    expect(runChecker('generate-key-ownership.mjs', root).status).toBe(0);
    expect(runChecker('generate-key-ownership.mjs', root, '--check').status).toBe(0);
  });

  it('writes one row per feature and leaves out OpenAPI extensions', async () => {
    const root = await createRepositoryWith('wiki/02-spec/f13-pagination.md', featurePage);

    runChecker('generate-key-ownership.mjs', root);

    expect(await readFile(join(root, ...constantPath.split('/')), 'utf8')).toContain(
      "  { feature: 'F13', phase: 1, keyPatterns: ['pagination', 'pagination[].name'] },\n",
    );
  });

  it('emits stainlex keys with origin stainlex', async () => {
    const root = await createRepositoryWith('wiki/02-spec/f13-pagination.md', featurePage);
    const stainlexPage = [
      '---',
      'id: F50',
      'phase: 3',
      'stainless_keys: []',
      'stainlex_keys: [mcp.tools, "mcp.tools[].name", x-stainlex-tool]',
      '---',
      '',
    ].join('\n');
    await writeFile(join(root, 'wiki', '02-spec', 'f50-mcp.md'), stainlexPage);

    runChecker('generate-key-ownership.mjs', root);

    const constant = await readFile(join(root, ...constantPath.split('/')), 'utf8');
    expect(constant).toContain(
      "  { feature: 'F50', phase: 3, keyPatterns: [], stainlexKeyPatterns: ['mcp.tools', 'mcp.tools[].name'] },\n",
    );
    expect(constant).toContain(
      "  { feature: 'F13', phase: 1, keyPatterns: ['pagination', 'pagination[].name'] },\n",
    );
  });

  it('fails when a stainlex key equals a stainless key', async () => {
    const root = await createRepositoryWith('wiki/02-spec/f13-pagination.md', featurePage);
    await writeFile(
      join(root, 'wiki', '02-spec', 'f50-mcp.md'),
      ['---', 'id: F50', 'phase: 3', 'stainlex_keys: [pagination]', '---', ''].join('\n'),
    );

    const run = runChecker('generate-key-ownership.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stderr).toContain('pagination');
  });

  it('fails when two pages claim the same stainlex key', async () => {
    const root = await createRepositoryWith(
      'wiki/02-spec/f50-mcp.md',
      ['---', 'id: F50', 'phase: 3', 'stainlex_keys: [mcp.tools]', '---', ''].join('\n'),
    );
    await writeFile(
      join(root, 'wiki', '02-spec', 'f51-cli.md'),
      ['---', 'id: F51', 'phase: 3', 'stainlex_keys: [mcp.tools]', '---', ''].join('\n'),
    );

    const run = runChecker('generate-key-ownership.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stderr).toContain('mcp.tools');
  });
});

describe('check-stainlex-key-sets', () => {
  const keySetPath = 'packages/config/src/constants/f50-stainlex-keys.constant.ts';
  const featurePage = [
    '---',
    'id: F50',
    'phase: 3',
    'stainlex_keys: [mcp.tools, "mcp.tools[].name", x-stainlex-tool]',
    '---',
    '',
  ].join('\n');
  const registryPath = 'packages/config/src/constants/stainlex-key-sets.constant.ts';
  const registrySource = 'export const stainlexKeySets = [f50StainlexKeys];';
  const keySet = [
    "export const f50StainlexKeys = { feature: 'F50', keys: [",
    "  { keyPattern: 'mcp.tools', schema: {}, isHonoured: true },",
    "  { keyPattern: 'mcp.tools[].name', schema: {}, isHonoured: true },",
    '] };',
    '',
  ].join('\n');

  it('passes when a feature page and its key set list the same keys', async () => {
    const root = await createRepositoryWith('wiki/02-spec/f50-mcp.md', featurePage);
    await mkdir(join(root, 'packages', 'config', 'src', 'constants'), { recursive: true });
    await writeFile(join(root, ...keySetPath.split('/')), keySet);
    await writeFile(join(root, ...registryPath.split('/')), registrySource);

    expect(runChecker('check-stainlex-key-sets.mjs', root).status).toBe(0);
  });

  it('fails on a key set that is never appended to stainlexKeySets', async () => {
    const root = await createRepositoryWith('wiki/02-spec/f50-mcp.md', featurePage);
    await mkdir(join(root, 'packages', 'config', 'src', 'constants'), { recursive: true });
    await writeFile(join(root, ...keySetPath.split('/')), keySet);
    await writeFile(join(root, ...registryPath.split('/')), 'export const stainlexKeySets = [];');

    const run = runChecker('check-stainlex-key-sets.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('F50: `f50StainlexKeys` is not appended to stainlexKeySets.');
  });

  it('fails on a key set that disagrees with stainlex_keys, in either direction', async () => {
    const root = await createRepositoryWith('wiki/02-spec/f50-mcp.md', featurePage);
    await mkdir(join(root, 'packages', 'config', 'src', 'constants'), { recursive: true });
    await writeFile(
      join(root, ...keySetPath.split('/')),
      keySet.replace("'mcp.tools[].name'", "'mcp.other'"),
    );

    const run = runChecker('check-stainlex-key-sets.mjs', root);

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('F50: `mcp.tools[].name` is in stainlex_keys but in no key set.');
    expect(run.stdout).toContain('F50: `mcp.other` is in a key set but not in stainlex_keys.');
  });

  it('fails on stainlex_keys with no key set at all', async () => {
    const root = await createRepositoryWith('wiki/02-spec/f50-mcp.md', featurePage);

    expect(runChecker('check-stainlex-key-sets.mjs', root).status).toBe(1);
  });
});

describe('generate-diagnostic-catalogue', () => {
  const stainlessTable = [
    '## Owning feature by category',
    '',
    '| Category prefix | Stainlex owner |',
    '|---|---|',
    '| `Endpoint` | [F6](../02-spec/f06-resources-and-methods.md) |',
    '',
    '## Every documented code',
    '',
    '| Code | Sev | Meaning (paraphrased) |',
    '|---|---|---|',
    '| `Endpoint/NotFound` | E | A configured endpoint does not exist. |',
    '',
    '## Open items',
    '',
  ].join('\n');
  const stainlexTable = [
    '### Stainlex-only codes',
    '',
    '| Code | Severity | Raised when | Specified on |',
    '|---|---|---|---|',
    '| `Config/SchemaViolation` | Error | A value fails the schema | [F2](f02-config-file.md) |',
    '',
    '**Out of scope**',
    '',
  ].join('\n');
  const stainlessPath = 'wiki/03-stainless-reference/diagnostics-catalogue.md';
  const stainlexPath = 'wiki/02-spec/f04-diagnostics.md';

  it('fails --check when a wiki row is added', async () => {
    const root = await createRepositoryWith(stainlessPath, stainlessTable);
    await mkdir(dirname(join(root, ...stainlexPath.split('/'))), { recursive: true });
    await writeFile(join(root, ...stainlexPath.split('/')), stainlexTable);

    expect(runChecker('generate-diagnostic-catalogue.mjs', root, '--check').status).toBe(1);
    expect(runChecker('generate-diagnostic-catalogue.mjs', root).status).toBe(0);
    expect(runChecker('generate-diagnostic-catalogue.mjs', root, '--check').status).toBe(0);

    await writeFile(
      join(root, ...stainlessPath.split('/')),
      stainlessTable.replace(
        '\n\n## Open items',
        '\n| `Endpoint/IsIgnored` | N | Deliberately ignored. |\n\n## Open items',
      ),
    );

    const staleRun = runChecker('generate-diagnostic-catalogue.mjs', root, '--check');
    expect(staleRun.status).toBe(1);
    expect(staleRun.stdout).toContain('stainless-diagnostics.constant.ts: stale');
  });

  it('refuses a wrapped table row instead of dropping it silently', async () => {
    const wrappedTable = replaceOnce(
      stainlessTable,
      '| `Endpoint/NotFound` | E | A configured endpoint does not exist. |',
      ['| `Endpoint/NotFound` | E | A configured endpoint', 'does not exist. |'].join('\n'),
    );
    const root = await createRepositoryWith(stainlessPath, wrappedTable);
    await mkdir(dirname(join(root, ...stainlexPath.split('/'))), { recursive: true });
    await writeFile(join(root, ...stainlexPath.split('/')), stainlexTable);

    const run = runChecker('generate-diagnostic-catalogue.mjs', root, '--check');

    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('does not exist. |');
  });

  it('refuses a row after a blank line inside a section instead of dropping it silently', async () => {
    const splitTable = replaceOnce(
      stainlessTable,
      '| `Endpoint/NotFound` | E | A configured endpoint does not exist. |\n',
      [
        '| `Endpoint/NotFound` | E | A configured endpoint does not exist. |',
        '',
        '| `Endpoint/IsIgnored` | N | Deliberately ignored. |',
        '',
      ].join('\n'),
    );
    const root = await createRepositoryWith(stainlessPath, splitTable);
    await mkdir(dirname(join(root, ...stainlexPath.split('/'))), { recursive: true });
    await writeFile(join(root, ...stainlexPath.split('/')), stainlexTable);

    const run = runChecker('generate-diagnostic-catalogue.mjs', root, '--check');

    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('Endpoint/IsIgnored');
  });
});

describe('fixture third-party dependencies (D78)', () => {
  const fixtureDependencies = ['ws', 'standardwebhooks'];

  /**
   * Lists every workspace package that declares a dependency of any kind.
   *
   * @param dependency npm package name to look for
   * @returns the sorted package names that declare it
   */
  async function listDeclaringPackages(dependency: string): Promise<string[]> {
    const manifestPaths = [
      join(repositoryRoot, 'package.json'),
      ...['packages', 'packages/targets', 'apps'].flatMap((group) =>
        readdirSync(join(repositoryRoot, ...group.split('/')), { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => join(repositoryRoot, ...group.split('/'), entry.name, 'package.json')),
      ),
    ].filter((manifestPath) => existsSync(manifestPath));
    const declaring: string[] = [];
    for (const manifestPath of manifestPaths) {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as IPackageManifest;
      const declared = [
        manifest.dependencies,
        manifest.devDependencies,
        manifest.peerDependencies,
        manifest.optionalDependencies,
      ].some((group) => group !== undefined && dependency in group);
      if (declared) declaring.push(manifest.name);
    }
    return declaring.sort();
  }

  /**
   * The workspace packages allowed to declare each fixture dependency: the conformance fixtures
   * (D78), and also the root, whose check toolchain type-checks and tests a generated SDK: for `ws`
   * a WebSocket SDK (OD-28), for `standardwebhooks` a webhook SDK (M2b task 80, under the same
   * OD-28 rule; OD-34).
   */
  const allowedDeclarers: ReadonlyMap<string, readonly string[]> = new Map([
    ['ws', ['@stainlex/conformance', 'stainlex']],
    ['standardwebhooks', ['@stainlex/conformance', 'stainlex']],
  ]);

  it.each(fixtureDependencies)('declares %s only where D78 and OD-28 allow', async (dependency) => {
    expect(await listDeclaringPackages(dependency)).toEqual(allowedDeclarers.get(dependency));
  });
});

describe('the determinism fixture list', () => {
  const fixtures = listDeterminismFixtures(repositoryRoot);

  it('lists a TypeScript, a Python, a Go and the init fixture in a fixed order', () => {
    const names = fixtures.map(({ name }) => name);

    expect(
      names.filter((name) => !name.startsWith('conformance/') && !name.startsWith('postman/')),
    ).toEqual([
      'acme/m0',
      'acme/m1',
      'readme',
      'endpoints-30',
      'determinism/python',
      'determinism/go',
      'init/petstore-swagger2',
    ]);
    expect(names.filter((name) => name.startsWith('conformance/'))).toEqual(
      names.filter((name) => name.startsWith('conformance/')).sort(),
    );
    expect(names.filter((name) => name.startsWith('postman/'))).toEqual([
      'postman/petstore-swagger2',
      'postman/monitor-cards',
      'postman/acme-m1',
      'postman/conformance-auth',
      'postman/conformance-auth-oauth',
      'postman/conformance-pagination',
    ]);
    expect(names).toEqual(listDeterminismFixtures(repositoryRoot).map(({ name }) => name));
  });

  it('builds one target per fixture: the Python and Go fixtures their own, the Postman ones generate collections, the rest TypeScript', () => {
    const targetsByName = new Map(fixtures.map(({ name, target }) => [name, target]));
    const ownTarget = ['determinism/python', 'determinism/go'];
    const typescriptFixtures = fixtures.filter(
      ({ name }) => !ownTarget.includes(name) && !name.startsWith('postman/'),
    );

    expect(targetsByName.get('determinism/python')).toBe('python');
    expect(targetsByName.get('determinism/go')).toBe('go');
    expect(typescriptFixtures.map(({ target }) => target)).toEqual(
      typescriptFixtures.map(() => 'typescript'),
    );
    expect(
      fixtures.filter(({ name }) => name.startsWith('postman/')).map(({ target }) => target),
    ).toEqual(['postman', 'postman', 'postman', 'postman', 'postman', 'postman']);
  });

  it('sources the init fixture from the petstore spec, which `stainlex init` turns into a config', () => {
    const init = fixtures.find(({ name }) => name === 'init/petstore-swagger2');

    expect(init?.initSpecFileName).toBe('openapi3.yaml');
    expect(existsSync(join(init?.directory ?? '', 'openapi3.yaml'))).toBe(true);
  });

  it('passes the petstore spec to the Postman petstore fixture, which keeps its own config', () => {
    const petstore = fixtures.find(({ name }) => name === 'postman/petstore-swagger2');

    expect(petstore?.postmanSpecFileName).toBe('openapi3.yaml');
    expect(existsSync(join(petstore?.directory ?? '', 'stainless.yml'))).toBe(true);
    expect(fixtures.filter(({ postmanSpecFileName }) => postmanSpecFileName !== null)).toHaveLength(
      1,
    );
  });

  it('gives every other fixture a config of its own, so none runs `init`', () => {
    const others = fixtures.filter(({ name }) => name !== 'init/petstore-swagger2');

    expect(others.filter(({ initSpecFileName }) => initSpecFileName !== null)).toEqual([]);
    expect(others.filter(({ directory }) => !existsSync(join(directory, 'stainless.yml')))).toEqual(
      [],
    );
  });
});
