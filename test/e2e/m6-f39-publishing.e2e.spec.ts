import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { runReleaseDoctorScript } from '../../packages/release/src/services/release-doctor-script.spec-support.js';
import { startFakeNpmRegistry } from '../support/fake-npm-registry.mts';
import type {
  IFakeNpmPackument,
  IFakeNpmRegistry,
} from '../support/interfaces/i-registry-fakes.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { startScriptedGithubApi } from '../support/scripted-github-api.mjs';
import { repositoryRoot, resolveSuiteScratchRoot, runTool, testTimeoutMs } from './e2e-support.js';
import {
  buildAcmePythonSdk,
  buildAcmeSdk,
  createReleaseRepository,
  publishRelease,
  runPublishScriptAgainstFake,
} from './m6-f39-publishing-support.js';

/**
 * F39 acceptance 1-5 end to end (M6 task 584). Each criterion runs the built CLI or the generated files
 * against the local fakes only: no network and no real publish.
 *
 * - 1, 4 and 5 build the acme fixture with the CLI and read the files it writes. 2, and the Python files
 *   of 5, use the Python SDK `build` writes since the Python writer shipped (task 520-P).
 * - 3 runs the generated `bin/publish-npm` with the real npm CLI against the fake npm registry (task 583).
 * - 4 publishes the release through the scripted GitHub API (task 567).
 *
 * UNCONFIRMED, and so not asserted here: that npmjs.org or PyPI behave as their fakes do, and the OIDC
 * token exchange itself. The fake npm registry's routes are the ones spike 554 observed against npm
 * 11.19.1, the script's dist-tag rule is the one observed in `hy-ts bin/publish-npm` (F39, release
 * workflow observed §5.4), and PyPI by OIDC is unobserved in any pinned SDK (§8).
 */
const scratchRoot = resolveSuiteScratchRoot('m6-f39-publishing');
const hostedCheckerPath = join(repositoryRoot, 'tools/check-no-hosted-stainless.mjs');
const publishNpmPath = 'bin/publish-npm';
const publishNpmWorkflowPath = '.github/workflows/publish-npm.yml';
const doctorScriptPath = 'bin/check-release-environment';
const doctorWorkflowPath = '.github/workflows/release-doctor.yml';
const packageName = '@acme/sdk';
/** The variables of a trusted publishing job. */
const oidcJob = { ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'fake-request-token' };

describe('F39 acceptance, end to end (M6 task 584)', () => {
  let oidcSdk = '';
  let tokenSdk = '';
  let publishOffSdk = '';
  let pypiSdk = '';
  let pypiDoctorScript = '';

  beforeAll(async () => {
    rmSync(scratchRoot, { recursive: true, force: true });
    mkdirSync(scratchRoot, { recursive: true });
    oidcSdk = await buildAcmeSdk(scratchRoot, 'oidc', '{ npm: { auth_method: oidc } }', null);
    tokenSdk = await buildAcmeSdk(scratchRoot, 'token', '{ npm: true }', null);
    publishOffSdk = await buildAcmeSdk(
      scratchRoot,
      'publish-off',
      '{ npm: true }',
      '{ publish_packages: false }',
    );
    pypiSdk = await buildAcmePythonSdk(scratchRoot, 'pypi');
    pypiDoctorScript = readFileSync(join(pypiSdk, doctorScriptPath), 'utf8');
  }, testTimeoutMs);

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it(
    'f39-acceptance-1: OIDC npm requests id-token: write, uses no NPM_TOKEN, and the doctor has no npm check',
    () => {
      const workflowText = readFileSync(join(oidcSdk, publishNpmWorkflowPath), 'utf8');

      expect(parse(workflowText)).toMatchObject({
        jobs: { publish: { permissions: { contents: 'read', 'id-token': 'write' } } },
      });
      expect(workflowText).not.toContain('NPM_TOKEN');
      expect(readFileSync(join(oidcSdk, doctorWorkflowPath), 'utf8')).not.toContain('NPM_TOKEN');
      expect(readFileSync(join(oidcSdk, doctorScriptPath), 'utf8')).not.toContain('NPM_TOKEN');
    },
    testTimeoutMs,
  );

  it(
    'f39-acceptance-2: the doctor of a real Python build fails naming PYPI_TOKEN when it is unset',
    () => {
      const { run } = runReleaseDoctorScript(pypiDoctorScript, {});

      expect(run.status).toBe(1);
      expect(run.stdout).toContain('PYPI_TOKEN');
    },
    testTimeoutMs,
  );

  describe('f39-acceptance-3: bin/publish-npm against the fake npm registry', () => {
    let registry: IFakeNpmRegistry;

    /** Publishes a version of a package with the SDK's own script and `package.json`, and the fields given. */
    const publishSdk = (
      name: string,
      version: string,
      fields: Readonly<Record<string, object>> = {},
      variables?: Readonly<Record<string, string>>,
    ): ReturnType<typeof runPublishScriptAgainstFake> => {
      const releasePath = mkdtempSync(join(scratchRoot, 'release-'));
      const manifest = JSON.parse(readFileSync(join(tokenSdk, 'package.json'), 'utf8')) as object;
      writeFileSync(
        join(releasePath, 'package.json'),
        JSON.stringify({ ...manifest, name, version, ...fields }),
      );
      const script = readFileSync(join(tokenSdk, publishNpmPath), 'utf8');
      return runPublishScriptAgainstFake(script, version, registry, {
        sdkTree: releasePath,
        variables,
      });
    };
    /** Publishes, and returns the access level npm sent, or `undefined` when it sent no publish. */
    const findSentLevel = async (
      ...release: Parameters<typeof publishSdk>
    ): Promise<string | null | undefined> => {
      const publishCount = registry.sentLevels.length;
      const { exitCode, output } = await publishSdk(...release);
      const isHeld = registry.readPackument(release[0])?.versions[release[1]] !== undefined;
      expect(exitCode === 0, output).toBe(isHeld);
      return registry.sentLevels[publishCount];
    };

    beforeAll(async () => {
      registry = await startFakeNpmRegistry();
    });

    afterAll(async () => {
      await registry.stop();
    });

    it(
      'tags beta while a stable version exists, then latest for the stable release',
      async () => {
        const distTags = (): IFakeNpmPackument['dist-tags'] | undefined =>
          registry.readPackument(packageName)?.['dist-tags'];

        const stable = await publishSdk(packageName, '1.1.0');
        expect(stable.exitCode, stable.output).toBe(0);
        expect(distTags()).toEqual({ latest: '1.1.0' });

        const beta = await publishSdk(packageName, '1.2.0-beta.1');
        expect(beta.exitCode, beta.output).toBe(0);
        expect(distTags()).toEqual({ latest: '1.1.0', beta: '1.2.0-beta.1' });

        const release = await publishSdk(packageName, '1.2.0');
        expect(release.exitCode, release.output).toBe(0);
        expect(distTags()).toEqual({ latest: '1.2.0', beta: '1.2.0-beta.1' });
        expect(registry.readPackument(packageName)?.access).toBe('public');
      },
      testTimeoutMs,
    );

    it(
      'uploads nothing and succeeds when a version is published a second time',
      async () => {
        const first = await publishSdk('@acme/twice', '1.0.0');
        const uploadCount = registry.sentLevels.length;
        const second = await publishSdk('@acme/twice', '1.0.0');

        expect([first.exitCode, second.exitCode], second.output).toEqual([0, 0]);
        expect(registry.sentLevels).toHaveLength(uploadCount);
      },
      testTimeoutMs,
    );

    it(
      'opens a new package only, and never one that its owner made private (R89)',
      async () => {
        expect(await findSentLevel('@acme/levels', '1.0.0')).toBe('public');
        registry.restrictPackage('@acme/levels');
        expect(await findSentLevel('@acme/levels', '1.1.0')).toBeNull();
        expect(await findSentLevel('@acme/levels', '1.2.0', {}, oidcJob)).toBeNull();
        expect(registry.readPackument('@acme/levels')?.access).toBe('restricted');
      },
      testTimeoutMs,
    );

    it(
      'names no level for a package without a latest tag, which npm view answers nothing for',
      async () => {
        const name = '@acme/untagged';
        const body = {
          name,
          access: 'public',
          versions: { '1.0.0': { name, version: '1.0.0' } },
          'dist-tags': { next: '1.0.0' },
        };
        const address = `${registry.origin}/${encodeURIComponent(name)}`;
        await fetch(address, { method: 'PUT', body: JSON.stringify(body) });
        registry.restrictPackage(name);

        expect(await findSentLevel(name, '1.1.0')).toBeNull();
        expect(registry.readPackument(name)?.access).toBe('restricted');
        expect(registry.readPackument(name)?.['dist-tags'].latest).toBe('1.1.0');
      },
      testTimeoutMs,
    );

    it(
      'names no level for a package that only the registry of publishConfig has (R89)',
      async () => {
        const name = '@acme/elsewhere';
        const other = await startFakeNpmRegistry();
        try {
          const body = {
            name,
            access: 'public',
            versions: { '1.0.0': { name, version: '1.0.0' } },
            'dist-tags': { latest: '1.0.0' },
          };
          const address = `${other.origin}/${encodeURIComponent(name)}`;
          await fetch(address, { method: 'PUT', body: JSON.stringify(body) });
          other.restrictPackage(name);
          const npmConfigPath = join(scratchRoot, 'elsewhere.npmrc');
          writeFileSync(npmConfigPath, `${other.origin.replace('http:', '')}/:_authToken=fake\n`);

          const fields = { publishConfig: { '@acme:registry': `${other.origin}/` } };
          const { exitCode, output } = await publishSdk(name, '1.1.0', fields, {
            NPM_TOKEN: 'fake',
            NPM_CONFIG_GLOBALCONFIG: npmConfigPath,
          });

          expect(exitCode, output).toBe(0);
          expect(other.sentLevels).toEqual(['public', null]);
          expect(other.readPackument(name)?.access).toBe('restricted');
        } finally {
          await other.stop();
        }
      },
      testTimeoutMs,
    );

    it(
      'names no level for a package npm has when the npm config names a tag it does not have',
      async () => {
        const job = { NPM_TOKEN: 'fake', NPM_CONFIG_TAG: 'next' };

        expect(await findSentLevel('@acme/tagged', '1.0.0')).toBe('public');
        registry.restrictPackage('@acme/tagged');
        expect(await findSentLevel('@acme/tagged', '1.1.0', {}, job)).toBeNull();
        expect(registry.readPackument('@acme/tagged')?.access).toBe('restricted');
      },
      testTimeoutMs,
    );

    it(
      "keeps the user's own restricted level, and creates no package with trusted publishing",
      async () => {
        const restricted = { publishConfig: { access: 'restricted' } };

        // The fake refuses a new private package, as npmjs does for an account without a paid plan.
        expect(await findSentLevel('@acme/private', '1.0.0', restricted)).toBe('restricted');
        expect(await findSentLevel('@acme/unseen', '1.0.0', {}, oidcJob)).toBeNull();
        expect(registry.readPackument('@acme/private')).toBeUndefined();
        expect(registry.readPackument('@acme/unseen')).toBeUndefined();
      },
      testTimeoutMs,
    );

    it(
      "publishes from the job's repository when package.json names none, and else from its own",
      async () => {
        const job = {
          NPM_TOKEN: 'fake',
          GITHUB_SERVER_URL: 'https://github.com',
          GITHUB_REPOSITORY: 'acme/acme-typescript',
        };
        const own = { type: 'git', url: 'git+https://github.com/acme/monorepo.git' };

        expect(await findSentLevel('@acme/repository', '1.0.0', {}, job)).toBe('public');
        expect(
          await findSentLevel('@acme/repository', '1.1.0', { repository: own }, job),
        ).toBeNull();
        expect(registry.readPackument('@acme/repository')?.versions).toMatchObject({
          '1.0.0': {
            repository: { type: 'git', url: 'git+https://github.com/acme/acme-typescript.git' },
          },
          '1.1.0': { repository: own },
        });
      },
      testTimeoutMs,
    );
  });

  describe('f39-acceptance-4: publish_packages: false', () => {
    let api: IScriptedGithubApi;

    beforeAll(async () => {
      api = await startScriptedGithubApi();
    });

    afterAll(async () => {
      await api.stop();
    });

    it(
      'gives a release on the scripted API and no publish job',
      async () => {
        const repository = createReleaseRepository(join(scratchRoot, 'release'));

        const outcome = await publishRelease(repository, api);

        expect(outcome).toMatchObject({ tag: 'v1.0.0', isTagPushed: true, isReleaseCreated: true });
        expect(api.listReleases('o', 'r').map(({ tag_name: tag }) => tag)).toEqual(['v1.0.0']);
        for (const absent of [publishNpmWorkflowPath, publishNpmPath, doctorWorkflowPath]) {
          expect(() => readFileSync(join(publishOffSdk, absent))).toThrow(/ENOENT/);
        }
        expect(readFileSync(join(tokenSdk, publishNpmWorkflowPath), 'utf8')).toContain('publish:');
      },
      testTimeoutMs,
    );
  });

  it(
    'f39-acceptance-5: check-no-hosted-stainless --sdk-output passes on every fixture SDK',
    async () => {
      const fixtureSdks = [
        oidcSdk,
        tokenSdk,
        publishOffSdk,
        pypiSdk,
        join(repositoryRoot, 'test/fixtures/breaking/sdk-repo'),
      ];

      for (const sdk of fixtureSdks) {
        const outcome = await runTool(
          process.execPath,
          [hostedCheckerPath, '--root', sdk, '--sdk-output'],
          repositoryRoot,
        );
        expect(outcome.exitCode, `${sdk}\n${outcome.output}`).toBe(0);
      }
    },
    testTimeoutMs,
  );
});
