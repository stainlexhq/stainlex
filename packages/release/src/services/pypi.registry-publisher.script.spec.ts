import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import {
  type ISdkModel,
  PackageManager,
  pypiRegistry,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { afterAll, describe, expect, it } from 'vitest';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { createScratchPypiSdk, runPypiPublishScript } from './pypi-registry-stubs.spec-support.js';
import { PypiRegistryPublisher } from './pypi.registry-publisher.js';

const { model: acmeModel } = await loadAcmeFixture();
const model: ISdkModel = {
  ...acmeModel,
  client: { ...acmeModel.client, packageManager: PackageManager.pnpm },
  targetPackages: [
    {
      target: 'python',
      packageName: 'acme',
      directory: '.',
      releaseAssetPattern: null,
      registries: [
        { registry: pypiRegistry, authMethod: RegistryAuthMethod.oidc, releaseEnvironment: null },
      ],
    },
  ],
};
const script =
  new PypiRegistryPublisher().listFiles(model).find(({ path }) => path === 'bin/publish-pypi')
    ?.content ?? '';
const scratchDirectories: string[] = [];

/** Publishes with the generated script against the uv stub, with the job's credentials. */
function publish(
  credentials: Readonly<Record<string, string>>,
): ReturnType<typeof runPypiPublishScript> {
  const scratch = createScratchPypiSdk(script);
  scratchDirectories.push(scratch);
  return runPypiPublishScript(scratch, credentials);
}

afterAll(() => {
  for (const scratch of scratchDirectories) {
    rmSync(scratch, { recursive: true, force: true });
  }
});

describe('bin/publish-pypi, run against a uv stub (F39, task 580)', () => {
  it('under OIDC, builds a clean dist and publishes through uv with no token', () => {
    const { run, calls } = publish({ ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'stub-request-token' });
    const dist = join(scratchDirectories.at(-1) ?? '', 'sdk/dist');

    expect(run.status).toBe(0);
    expect(calls).toEqual(['uv build', 'uv publish --check-url https://pypi.org/simple/']);
    expect(readdirSync(dist)).toEqual(['stub-1.0.0.whl']);
  });

  it('with PYPI_TOKEN, publishes through uv with the token in the environment, not the arguments', () => {
    const { run, calls } = publish({ PYPI_TOKEN: 'pypi-stub-token' });

    expect(run.status).toBe(0);
    expect(calls).toEqual([
      'uv build',
      'uv publish --check-url https://pypi.org/simple/',
      'uv-publish-token-env set',
    ]);
  });

  it('never prints PYPI_TOKEN or writes it to disk', () => {
    const sentinel = 'pypi-SENTINEL_0123456789';
    const { run, calls } = publish({ PYPI_TOKEN: sentinel });
    const scratch = scratchDirectories.at(-1) ?? '';
    // Every file the run could write; the launcher, which holds the job's environment, is the spec's.
    const writtenFiles = readdirSync(scratch, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name !== 'launch')
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'));

    expect(run.status).toBe(0);
    expect(run.stdout).not.toContain(sentinel);
    expect(run.stderr).not.toContain(sentinel);
    expect(calls.join('\n')).not.toContain(sentinel);
    expect(writtenFiles.filter((content) => content.includes(sentinel))).toEqual([]);
    expect(existsSync(join(scratch, 'home/.pypirc'))).toBe(false);
  });

  it('fails naming PYPI_TOKEN when there is neither a token nor the id-token permission', () => {
    const { run, calls } = publish({});

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('PYPI_TOKEN');
    expect(calls).toEqual([]);
  });
});
