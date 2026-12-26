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
/** The model with the MCP server's package beside the SDK's. */
const withMcpServer = (sdkModel: ISdkModel): ISdkModel => ({
  ...sdkModel,
  targetPackages: [
    ...sdkModel.targetPackages,
    {
      target: 'typescript',
      packageName: '@acme/sdk-mcp',
      directory: 'packages/mcp-server',
      releaseAssetPattern: '*.mcpb',
      registries: sdkModel.targetPackages.flatMap(({ registries }) => registries),
    },
  ],
});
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

  describe('the access level of its package.json', () => {
    const token = { NPM_TOKEN: 'npm_SENTINEL_0123456789' };
    /** Publishes 1.1.0 of a package whose `package.json` names an access level. */
    const publishWithAccess = (
      access: string,
      publishedVersions: readonly string[],
      credentials: Readonly<Record<string, string>>,
    ): string | null => {
      const scratch = createScratchSdk(script, '1.1.0');
      scratchDirectories.push(scratch);
      const manifest = { name: '@acme/sdk', version: '1.1.0', publishConfig: { access } };
      writeFileSync(join(scratch, 'sdk/package.json'), JSON.stringify(manifest));
      const { run, calls } = runPublishScript(scratch, publishedVersions, credentials);
      expect(run.status, run.stderr).toBe(0);
      expect(`${run.stdout}${run.stderr}`).not.toContain(token.NPM_TOKEN);
      return findPublishCall(calls);
    };

    it('is that of a new package', () => {
      expect(publishWithAccess('public', [], token)).toBe('oidc-npm publish --tag latest');
    });

    // npm changes the level of a package it has when a publish names one, which would open a private package.
    it('never makes a package that npm has already public', () => {
      const kept = 'oidc-npm publish --tag latest --no-access';

      expect(publishWithAccess('public', ['1.0.0'], token)).toBe(kept);
      expect(publishWithAccess('public', ['1.0.0'], oidcCredentials)).toBe(kept);
      // Trusted publishing cannot create a package, so one npm does not show without a token is private.
      expect(publishWithAccess('public', [], oidcCredentials)).toBe(kept);
    });

    it('is left as it is when it restricts the package', () => {
      expect(publishWithAccess('restricted', ['1.0.0'], token)).toBe(
        'oidc-npm publish --tag latest',
      );
    });
  });

  describe('the repository of its package.json, which npm compares with the one that publishes', () => {
    const job = {
      ...oidcCredentials,
      GITHUB_SERVER_URL: 'https://github.com',
      GITHUB_REPOSITORY: 'acme/acme-typescript',
    };
    /** Publishes a package whose `package.json` has the given fields, and lists what was run. */
    const listCalls = (
      fields: Readonly<Record<string, string>>,
      variables: Readonly<Record<string, string>>,
    ): readonly string[] => {
      const scratch = createScratchSdk(script, '1.1.0');
      scratchDirectories.push(scratch);
      const manifest = { name: '@acme/sdk', version: '1.1.0', ...fields };
      writeFileSync(join(scratch, 'sdk/package.json'), JSON.stringify(manifest));
      const { run, calls } = runPublishScript(scratch, [], variables);
      expect(run.status, run.stderr).toBe(0);
      return calls;
    };
    const isEdit = (call: string): boolean => call.startsWith('npm pkg');

    it('is this repository when it has none, before the build reads it', () => {
      expect(listCalls({}, job).slice(0, 3)).toEqual([
        'npm pkg set repository.type=git repository.url=git+https://github.com/acme/acme-typescript.git',
        'package.json changed',
        'pnpm run build',
      ]);
    });

    it('stays the one it has, and stays absent outside GitHub Actions', () => {
      expect(listCalls({ repository: 'github:acme/other' }, job).some(isEdit)).toBe(false);
      expect(listCalls({}, { NPM_TOKEN: 'secret-token' }).some(isEdit)).toBe(false);
    });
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

  /** Writes the scripts of an SDK with an MCP server into a scratch SDK, both packages at 1.0.0. */
  function createMcpScratch(): string {
    const files = new NpmRegistryPublisher().listFiles(withMcpServer(model));
    const scratch = createScratchSdk(
      files.find(({ path }) => path === 'bin/publish-npm')?.content ?? '',
      '1.0.0',
    );
    scratchDirectories.push(scratch);
    for (const { path, content } of files.filter((file) => file.path.startsWith('bin/'))) {
      writeFileSync(join(scratch, 'sdk', path), content);
    }
    for (const folder of ['packages/mcp-server', 'packages/mcp-server/publish']) {
      mkdirSync(join(scratch, 'sdk', folder), { recursive: true });
      writeFileSync(
        join(scratch, 'sdk', folder, 'package.json'),
        JSON.stringify({ name: '@acme/sdk-mcp', version: '1.0.0' }),
      );
    }
    return scratch;
  }

  it('publishes only what is missing on a second run, after the second package failed', () => {
    const scratch = createMcpScratch();
    const listPublished = (calls: readonly string[]): string[] =>
      calls.filter((call) => call.startsWith('published '));

    const failed = runPublishScript(scratch, [], {
      ...oidcCredentials,
      STUB_FAILING_PACKAGE: '@acme/sdk-mcp',
    });
    expect(failed.run.status).toBe(1);
    expect(listPublished(failed.calls)).toEqual(['published @acme/sdk@1.0.0']);

    const second = runPublishScript(scratch, [], oidcCredentials);
    expect(second.run.status).toBe(0);
    expect(second.run.stdout).toContain('@acme/sdk@1.0.0 is already on the registry');
    expect(listPublished(second.calls)).toEqual([
      'published @acme/sdk@1.0.0',
      'published @acme/sdk-mcp@1.0.0',
    ]);

    const third = runPublishScript(scratch, [], oidcCredentials);
    expect(third.run.status).toBe(0);
    expect(listPublished(third.calls)).toHaveLength(2);
  });

  describe('bin/upload-release-assets', () => {
    /** Uploads one bundle to a stub GitHub that has the given releases and assets. */
    function upload(
      variables: Readonly<Record<string, string>>,
      bundles: readonly string[] = ['acme_api.mcpb'],
    ): ReturnType<typeof runPublishScript> {
      const scratch = createMcpScratch();
      mkdirSync(join(scratch, 'sdk/assets'));
      for (const name of bundles) {
        writeFileSync(join(scratch, 'sdk/assets', name), 'bundle');
      }
      return runPublishScript(scratch, [], variables, './bin/upload-release-assets assets');
    }
    const uploadCall = (tag: string): string =>
      `gh release upload ${tag} assets/acme_api.mcpb --clobber`;

    it('uploads the bundle to the release that started the workflow', () => {
      const { run, calls } = upload({ RELEASE_TAG: 'v1.0.0', STUB_RELEASES: 'v1.0.0' });

      expect(run.status).toBe(0);
      expect(calls.at(-1)).toBe(uploadCall('v1.0.0'));
    });

    it('leaves a bundle that is there already, and replaces one whose upload broke off', () => {
      const settings = { RELEASE_TAG: 'v1.0.0', STUB_RELEASES: 'v1.0.0' };
      const there = upload({ ...settings, STUB_ASSETS: 'acme_api.mcpb:uploaded' });
      const broken = upload({ ...settings, STUB_ASSETS: 'acme_api.mcpb:starter' });

      expect(there.run.status).toBe(0);
      expect(there.run.stdout).toContain('already');
      expect(there.calls.some((call) => call.startsWith('gh release upload'))).toBe(false);
      expect(broken.calls.at(-1)).toBe(uploadCall('v1.0.0'));
    });

    it('says what to do when GitHub takes no more files', () => {
      const { run } = upload({
        RELEASE_TAG: 'v1.0.0',
        STUB_RELEASES: 'v1.0.0',
        STUB_UPLOAD_FAILS: '1',
      });

      expect(run.status).toBe(1);
      expect(run.stderr).toContain(
        'assets/acme_api.mcpb could not be attached to the release v1.0.0',
      );
      expect(run.stderr).toContain('immutable releases');
    });

    it.each(['v1.0.0', '1.0.0'])('finds the release %s by the version when run by hand', (tag) => {
      const { run, calls } = upload({ RELEASE_TAG: '', STUB_RELEASES: tag });

      expect(run.status).toBe(0);
      expect(calls.at(-1)).toBe(uploadCall(tag));
    });

    it('fails without a release, and without a file to upload', () => {
      const withoutRelease = upload({ RELEASE_TAG: '', STUB_RELEASES: '' });
      const withoutFile = upload({ RELEASE_TAG: 'v1.0.0', STUB_RELEASES: 'v1.0.0' }, []);

      expect(withoutRelease.run.status).toBe(1);
      expect(withoutRelease.run.stderr).toContain('no GitHub release for version 1.0.0');
      expect(withoutFile.run.status).toBe(1);
      expect(withoutFile.run.stderr).toContain('no file to upload');
    });

    it('reads a hostile tag and file name as text', () => {
      const tag = '$(touch owned);x';
      const { run, calls } = upload({ RELEASE_TAG: tag, STUB_RELEASES: tag }, ['a b;$(id).mcpb']);

      expect(run.status).toBe(0);
      expect(calls.at(-1)).toBe(`gh release upload ${tag} assets/a b;$(id).mcpb --clobber`);
    });
  });

  describe('bin/check-npm-packages', () => {
    const token = { NPM_TOKEN: 'secret-token' };
    const both = '@acme/sdk @acme/sdk-mcp';
    const check = (
      variables: Readonly<Record<string, string>>,
    ): ReturnType<typeof runPublishScript> & { scratch: string } => {
      const scratch = createMcpScratch();
      const outcome = runPublishScript(
        scratch,
        [],
        variables,
        './bin/check-npm-packages . packages/mcp-server',
      );
      return { ...outcome, scratch };
    };

    it.each([
      ['both names are free', {}],
      ['the user may write to both', { STUB_NPM_PACKAGES: both, STUB_WRITABLE: both }],
      ['the user is a maintainer of both', { STUB_NPM_PACKAGES: both, STUB_MAINTAINED: both }],
      [
        'the SDK is published and the name of the server is free',
        { STUB_NPM_PACKAGES: '@acme/sdk', STUB_WRITABLE: '@acme/sdk' },
      ],
    ])('passes with a token when %s', (_case, variables) => {
      const { run } = check({ ...token, ...variables });

      expect(run.stderr).toBe('');
      expect(run.status).toBe(0);
    });

    it('fails with a token when the name of the server belongs to someone else', () => {
      const { run } = check({ ...token, STUB_NPM_PACKAGES: both, STUB_WRITABLE: '@acme/sdk' });

      expect(run.status).toBe(1);
      expect(run.stderr).toContain('@acme/sdk-mcp is on npm already, and stub-user');
      expect(run.stderr).not.toContain('@acme/sdk is on npm');
    });

    it('fails when npm refuses the token, and never shows or stores it', () => {
      const { run, scratch } = check({ NPM_TOKEN: 'refused-token' });
      const stored = readdirSync(scratch, { recursive: true, withFileTypes: true })
        .filter(
          (entry) =>
            entry.isFile() && entry.name !== 'launch' && !entry.parentPath.endsWith('stubs'),
        )
        .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'))
        .join('');

      expect(run.status).toBe(1);
      expect(run.stderr).toContain('NPM_TOKEN');
      expect(`${run.stdout}${run.stderr}${stored}`).not.toContain('refused-token');
    });

    it('fails without a token for a package that trusted publishing cannot create', () => {
      const { run } = check({ STUB_NPM_PACKAGES: '@acme/sdk' });

      expect(run.status).toBe(1);
      expect(run.stderr).toContain('@acme/sdk-mcp is not on npm yet');
      expect(run.stderr).not.toContain('@acme/sdk is not');
      expect(run.stderr).toContain(
        "'npm publish --tag latest --access=<public or restricted>' in packages/mcp-server/publish",
      );
      expect(run.stderr).toContain("allow 'npm publish'");
      expect(run.stderr).toContain('within two days');
      expect(check({}).run.stderr).toContain(
        "'npm publish --tag latest --access=<public or restricted>' in .,",
      );
      expect(check({ STUB_NPM_PACKAGES: both }).run.status).toBe(0);
    });
  });

  it('publishes the root package, then the MCP server package from its staged folder (task 725)', () => {
    const scratch = createMcpScratch();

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
