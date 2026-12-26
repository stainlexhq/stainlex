import {
  type IRegistryPublishingModel,
  type ISdkModel,
  type ITargetPackageModel,
  npmRegistry,
  PackageManager,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { NpmRegistryPublisher } from './npm.registry-publisher.js';

const { model: acmeModel } = await loadAcmeFixture();
const npmRegistryPublisher = new NpmRegistryPublisher();
const workflowPath = '.github/workflows/publish-npm.yml';
const scriptPath = 'bin/publish-npm';

/**
 * The acme model with its TypeScript package published to the given registries.
 *
 * @param registries - the package's registries.
 * @param packageManager - the SDK's package manager.
 */
function publishing(
  registries: readonly IRegistryPublishingModel[],
  packageManager: PackageManager = PackageManager.pnpm,
): ISdkModel {
  return {
    ...acmeModel,
    client: { ...acmeModel.client, packageManager },
    targetPackages: [
      {
        target: 'typescript',
        packageName: 'acme',
        directory: '.',
        releaseAssetPattern: null,
        registries,
      },
    ],
  };
}

/** The npm entry with the given auth method and environment. */
function npmEntry(
  authMethod: RegistryAuthMethod,
  releaseEnvironment: string | null = null,
): IRegistryPublishingModel {
  return { registry: npmRegistry, authMethod, releaseEnvironment };
}

/** Reads one written file's text. */
function readFile(model: ISdkModel, path: string): string {
  const file = npmRegistryPublisher.listFiles(model).find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

describe('NpmRegistryPublisher (F39, task 579)', () => {
  it('names its registry npm', () => {
    expect(npmRegistryPublisher.registry).toBe('npm');
  });

  it('writes the workflow, then the script, when the package is published to npm', () => {
    const files = npmRegistryPublisher.listFiles(publishing([npmEntry(RegistryAuthMethod.oidc)]));

    expect(files.map(({ path }) => path)).toEqual([workflowPath, scriptPath]);
  });

  it('writes nothing and checks nothing when the package is not published to npm', () => {
    const model = publishing([]);

    expect(npmRegistryPublisher.listFiles(model)).toEqual([]);
    expect(npmRegistryPublisher.listDoctorChecks(model)).toEqual([]);
  });

  it('under OIDC, requests id-token: write and passes no NPM_TOKEN; the doctor checks nothing (F39 acceptance 1)', () => {
    const model = publishing([npmEntry(RegistryAuthMethod.oidc)]);
    const workflowText = readFile(model, workflowPath);

    expect(parse(workflowText)).toEqual({
      name: 'Publish NPM',
      on: { workflow_dispatch: null, release: { types: ['published'] } },
      jobs: {
        publish: {
          name: 'publish',
          'runs-on': 'ubuntu-latest',
          permissions: { contents: 'read', 'id-token': 'write' },
          steps: [
            { uses: 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803' },
            {
              name: 'Set up Node',
              uses: 'actions/setup-node@3235b876344d2a9aa001b8d1453c930bba69e610',
              with: { 'node-version': '24' },
            },
            { name: 'Install pnpm', run: 'npm install --global pnpm' },
            { name: 'Install dependencies', run: 'pnpm install\n' },
            { name: 'Publish to NPM', run: 'bash ./bin/publish-npm\n' },
          ],
        },
      },
    });
    expect(workflowText).not.toContain('NPM_TOKEN');
    expect(npmRegistryPublisher.listDoctorChecks(model)).toEqual([]);
  });

  it('with a token, passes NPM_TOKEN from its secret, requests no id-token, and the doctor checks it', () => {
    const model = publishing([npmEntry(RegistryAuthMethod.token)], PackageManager.yarn);
    const workflowText = readFile(model, workflowPath);

    expect(parse(workflowText)).toMatchObject({
      jobs: {
        publish: {
          permissions: { contents: 'read' },
          steps: [
            { uses: 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803' },
            {
              name: 'Set up Node',
              uses: 'actions/setup-node@3235b876344d2a9aa001b8d1453c930bba69e610',
              with: { 'node-version': '24' },
            },
            { name: 'Install dependencies', run: 'yarn install\n' },
            {
              name: 'Publish to NPM',
              run: 'bash ./bin/publish-npm\n',
              env: { NPM_TOKEN: `\${{ secrets.NPM_TOKEN }}` },
            },
          ],
        },
      },
    });
    expect(workflowText).not.toContain('id-token');
    expect(npmRegistryPublisher.listDoctorChecks(model)).toEqual([
      { registry: 'npm', variableName: 'NPM_TOKEN', releaseEnvironment: null },
    ]);
  });

  it('runs the job in release_environment when it is set', () => {
    const model = publishing([npmEntry(RegistryAuthMethod.oidc, 'production-release')]);

    expect(parse(readFile(model, workflowPath))).toMatchObject({
      jobs: { publish: { environment: 'production-release' } },
    });
    expect(readFile(publishing([npmEntry(RegistryAuthMethod.oidc)]), workflowPath)).not.toContain(
      'environment:',
    );
  });

  it('quotes release_environment, so free text cannot change the workflow', () => {
    const environmentName = 'prod: eu #1';
    const model = publishing([npmEntry(RegistryAuthMethod.oidc, environmentName)]);

    expect(parse(readFile(model, workflowPath))).toMatchObject({
      jobs: { publish: { environment: environmentName, 'runs-on': 'ubuntu-latest' } },
    });
  });

  it('pins every action by a full commit SHA and names no hosted Stainless piece', () => {
    const workflowText = readFile(publishing([npmEntry(RegistryAuthMethod.token)]), workflowPath);

    expect(workflowText.match(/uses: \S+/g)).toEqual([
      'uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803',
      'uses: actions/setup-node@3235b876344d2a9aa001b8d1453c930bba69e610',
    ]);
    expect(workflowText).not.toMatch(/stainless/i);
  });

  it.each([
    [PackageManager.pnpm, 'pnpm run build'],
    [PackageManager.yarn, 'yarn build'],
    [PackageManager.npm, 'npm run build'],
  ])('builds with the package manager in the script: %s', (packageManager, buildCommand) => {
    const scriptText = readFile(
      publishing([npmEntry(RegistryAuthMethod.oidc)], packageManager),
      scriptPath,
    );

    expect(scriptText.split('\n')).toContain(buildCommand);
    expect(scriptText.startsWith('#!/usr/bin/env bash\n')).toBe(true);
  });

  describe('multi-package publishing (F38, F39, D178, task 725)', () => {
    const npmRegistries = [npmEntry(RegistryAuthMethod.oidc)];
    const mcpServerPackage: ITargetPackageModel = {
      target: 'typescript',
      packageName: '@acme/sdk-mcp',
      directory: 'packages/mcp-server',
      releaseAssetPattern: null,
      registries: npmRegistries,
    };

    /** The acme model with a root package and the given MCP server package, listed in that order. */
    function withMcpServer(mcpPackage: ITargetPackageModel = mcpServerPackage): ISdkModel {
      return {
        ...acmeModel,
        targetPackages: [mcpPackage, ...publishing(npmRegistries).targetPackages],
      };
    }

    it('publishes . and the folder the MCP server is staged in', () => {
      const scriptText = readFile(withMcpServer(), scriptPath);

      expect(scriptText).toContain(
        '(publish_package . public)\n(publish_package packages/mcp-server/publish "$SERVER_ACCESS")\n',
      );
      expect(readFile(publishing(npmRegistries), scriptPath).includes('publish_package')).toBe(
        false,
      );
    });

    it('installs the packages of the server too, also when only the SDK is published', () => {
      const install = '          bash ./scripts/bootstrap\n';

      expect(readFile(withMcpServer(), workflowPath)).toContain(install);
      expect(
        readFile(withMcpServer({ ...mcpServerPackage, registries: [] }), workflowPath),
      ).toContain(install);
      expect(readFile(publishing(npmRegistries), workflowPath)).not.toContain('bootstrap');
    });

    it('lists only the packages published to npm', () => {
      const unpublished = { ...mcpServerPackage, registries: [] };

      expect(readFile(withMcpServer(unpublished), scriptPath)).not.toContain('publish_package');
    });

    it('keeps contents: read without a release asset', () => {
      expect(parse(readFile(withMcpServer(), workflowPath))).toMatchObject({
        jobs: { publish: { permissions: { contents: 'read' } } },
      });
    });

    it('keeps contents read without an MCP package', () => {
      const workflowText = readFile(publishing(npmRegistries), workflowPath);

      expect(Object.keys((parse(workflowText) as { jobs: object }).jobs)).toEqual(['publish']);
      expect(workflowText).not.toContain('contents: write');
      expect(npmRegistryPublisher.listFiles(publishing(npmRegistries))).toHaveLength(2);
      expect(npmRegistryPublisher.listRepositoryChecks(publishing(npmRegistries))).toEqual([]);
    });

    it('publishes both paths and uploads the bundle', () => {
      const withAsset = withMcpServer({ ...mcpServerPackage, releaseAssetPattern: '*.mcpb' });
      const workflowText = readFile(withAsset, workflowPath);

      expect(readFile(withAsset, scriptPath)).toContain(
        '(publish_package . public)\n(publish_package packages/mcp-server/publish "$SERVER_ACCESS")\n',
      );
      expect(parse(workflowText)).toMatchObject({
        jobs: {
          publish: { permissions: { contents: 'read', 'id-token': 'write' } },
          upload_release_assets: {
            needs: 'publish',
            permissions: { contents: 'write' },
            steps: [
              {
                uses: 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803',
                with: { 'persist-credentials': false },
              },
              {
                uses: 'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
                with: { name: 'release-assets', path: 'release-assets' },
              },
              {
                run: 'bash ./bin/upload-release-assets release-assets\n',
                env: {
                  GH_REPO: `\${{ github.repository }}`,
                  GH_TOKEN: `\${{ github.token }}`,
                  RELEASE_TAG: `\${{ github.event.release.tag_name }}`,
                },
              },
            ],
          },
        },
      });
      const { jobs } = parse(workflowText) as {
        jobs: { publish: { steps: object[] }; upload_release_assets: { permissions: object } };
      };
      expect(jobs.publish.steps.at(-1)).toEqual({
        name: 'Keep the release assets for the next job',
        uses: 'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
        with: {
          name: 'release-assets',
          path: 'packages/mcp-server/*.mcpb\n',
          'if-no-files-found': 'error',
          overwrite: true,
        },
      });
      expect(jobs.upload_release_assets.permissions).toEqual({ contents: 'write' });
      expect(workflowText.match(/contents: write/gu)).toHaveLength(1);
    });

    it('has the doctor check both packages, from their folders and never by name', () => {
      const [check, ...others] = npmRegistryPublisher.listRepositoryChecks(withMcpServer());

      expect(others).toEqual([]);
      expect(check?.test).toBe('bash ./bin/check-npm-packages . packages/mcp-server');
      expect(readFile(withMcpServer(), 'bin/check-npm-packages')).not.toContain('acme');
      expect(
        npmRegistryPublisher.listRepositoryChecks(
          withMcpServer({ ...mcpServerPackage, registries: [] }),
        ),
      ).toEqual([]);
    });
  });
});
