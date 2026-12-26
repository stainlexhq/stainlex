import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  type ISdkModel,
  npmRegistry,
  PackageManager,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { afterAll, describe, expect, it } from 'vitest';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { createScratchSdk, runPublishScript } from './npm-registry-stubs.spec-support.js';
import { NpmRegistryPublisher } from './npm.registry-publisher.js';

const { model: acmeModel } = await loadAcmeFixture();
const model: ISdkModel = {
  ...acmeModel,
  client: { ...acmeModel.client, packageManager: PackageManager.pnpm },
  targetPackages: [
    {
      target: 'typescript',
      packageName: '@acme/sdk',
      directory: '.',
      releaseAssetPattern: null,
      registries: [
        {
          registry: npmRegistry,
          authMethod: RegistryAuthMethod.oidc,
          releaseEnvironment: null,
        },
      ],
    },
  ],
};
const script =
  new NpmRegistryPublisher().listFiles(model).find(({ path }) => path === 'bin/publish-npm')
    ?.content ?? '';
const oidcCredentials = { ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'stub-request-token' };
const scratchDirectories: string[] = [];

/**
 * Publishes `version` with the generated script against a stub registry.
 *
 * @param version - the version the SDK's `package.json` declares.
 * @param publishedVersions - the versions already on the registry, oldest first.
 * @param credentials - the job's credentials.
 */
function publish(
  version: string,
  publishedVersions: readonly string[],
  credentials: Readonly<Record<string, string>> = oidcCredentials,
): ReturnType<typeof runPublishScript> {
  const scratch = createScratchSdk(script, version);
  scratchDirectories.push(scratch);
  return runPublishScript(scratch, publishedVersions, credentials);
}

/** The arguments the installed npm published with, or `null` when nothing was published. */
function findPublishCall(calls: readonly string[]): string | null {
  return calls.find((call) => call.startsWith('oidc-npm publish')) ?? null;
}

afterAll(() => {
  for (const scratch of scratchDirectories) {
    rmSync(scratch, { recursive: true, force: true });
  }
});

describe('bin/publish-npm, run against a stub registry (F39, task 579)', () => {
  it('publishes 1.0.0 as latest, then 1.1.0-beta.1 as beta once the stable version exists (F39 acceptance 3)', () => {
    const stable = publish('1.0.0', []);
    const beta = publish('1.1.0-beta.1', ['1.0.0']);

    expect(stable.run.status).toBe(0);
    expect(findPublishCall(stable.calls)).toBe('oidc-npm publish --tag latest');
    expect(beta.run.status).toBe(0);
    expect(findPublishCall(beta.calls)).toBe('oidc-npm publish --tag beta');
  });

  it('publishes 0.1.0-alpha.1 as latest when no stable version exists', () => {
    const neverPublished = publish('0.1.0-alpha.1', []);
    const onlyPrereleases = publish('0.1.0-alpha.2', ['0.1.0-alpha.1']);

    expect(findPublishCall(neverPublished.calls)).toBe('oidc-npm publish --tag latest');
    expect(findPublishCall(onlyPrereleases.calls)).toBe('oidc-npm publish --tag latest');
  });

  it('skips a version already on the registry and succeeds, publishing nothing', () => {
    const { run, calls } = publish('1.1.0', ['1.0.0', '1.1.0']);

    expect(run.status).toBe(0);
    expect(run.stdout).toContain('@acme/sdk@1.1.0 is already on the registry');
    expect(calls).toContain('npm view @acme/sdk@1.1.0 version');
    expect(findPublishCall(calls)).toBeNull();
  });

  it('builds before reading the version, and installs npm 11.6.2 to publish', () => {
    const { calls } = publish('1.0.0', []);

    expect(calls[0]).toBe('pnpm run build');
    expect(calls).toContain('npm install --prefix ../oidc/ npm@11.6.2');
  });

  it('never prints NPM_TOKEN or writes it to disk: the npm config holds a reference npm expands', () => {
    const sentinel = 'npm_SENTINEL_0123456789';
    const { run, calls } = publish('1.0.0', [], { NPM_TOKEN: sentinel });
    const scratch = scratchDirectories.at(-1) ?? '';
    // Every file the run could write; the launcher, which holds the job's environment, is the spec's.
    const writtenFiles = readdirSync(scratch, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name !== 'launch')
      .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'));

    expect(run.status).toBe(0);
    expect(calls[0]).toBe(`npm config set //registry.npmjs.org/:_authToken \${NPM_TOKEN}`);
    expect(readFileSync(join(scratch, 'home/.npmrc'), 'utf8')).toBe(
      `//registry.npmjs.org/:_authToken=\${NPM_TOKEN}\n`,
    );
    expect(run.stdout).not.toContain(sentinel);
    expect(run.stderr).not.toContain(sentinel);
    expect(writtenFiles.filter((content) => content.includes(sentinel))).toEqual([]);
    expect(findPublishCall(calls)).toBe('oidc-npm publish --tag latest');
  });

  it('fails naming NPM_TOKEN when there is neither a token nor the id-token permission', () => {
    const { run, calls } = publish('1.0.0', [], {});

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('NPM_TOKEN');
    expect(calls).toEqual([]);
  });

  it('publishes the root package, then the MCP server package from its staged folder (task 725)', () => {
    const multiPackageModel: ISdkModel = {
      ...model,
      targetPackages: [
        ...model.targetPackages,
        {
          target: 'typescript',
          releaseAssetPattern: null,
          registries: model.targetPackages.flatMap(({ registries }) => registries),
          packageName: '@acme/sdk-mcp',
          directory: 'packages/mcp-server',
        },
      ],
    };
    const multiScript =
      new NpmRegistryPublisher()
        .listFiles(multiPackageModel)
        .find(({ path }) => path === 'bin/publish-npm')?.content ?? '';
    const scratch = createScratchSdk(multiScript, '1.0.0');
    scratchDirectories.push(scratch);
    const mcpDirectory = join(scratch, 'sdk/packages/mcp-server/publish');
    mkdirSync(mcpDirectory, { recursive: true });
    writeFileSync(
      join(mcpDirectory, 'package.json'),
      JSON.stringify({ name: '@acme/sdk-mcp', version: '1.0.0' }),
    );

    const { run, calls } = runPublishScript(scratch, [], oidcCredentials);

    expect(run.status).toBe(0);
    expect(calls.filter((call) => call.startsWith('npm view @acme/sdk'))).toEqual([
      'npm view @acme/sdk@1.0.0 version',
      'npm view @acme/sdk version --json',
      'npm view @acme/sdk-mcp@1.0.0 version',
      'npm view @acme/sdk-mcp version --json',
    ]);
    expect(calls.filter((call) => call.startsWith('oidc-npm publish'))).toEqual([
      'oidc-npm publish --tag latest',
      'oidc-npm publish --tag latest',
    ]);
  });
});
