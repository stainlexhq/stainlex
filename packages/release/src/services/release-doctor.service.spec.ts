import {
  type IRegistryPublishingModel,
  type ISdkModel,
  npmRegistry,
  pypiRegistry,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { ReleaseDoctorEnvironmentConflictException } from '../exceptions/release-doctor-environment-conflict.exception.js';
import type { IRegistryPublisher } from '../ports/registry-publisher.port.js';
import { DockerRegistryPublisher } from './docker.registry-publisher.js';
import { NpmRegistryPublisher } from './npm.registry-publisher.js';
import { PypiRegistryPublisher } from './pypi.registry-publisher.js';
import { ReleaseDoctorService } from './release-doctor.service.js';

const { model: acmeModel } = await loadAcmeFixture();
const releaseDoctorService = new ReleaseDoctorService();
const npmPublisher = new NpmRegistryPublisher();
const pypiPublisher = new PypiRegistryPublisher();
const bothPublishers = [npmPublisher, pypiPublisher];
const workflowPath = '.github/workflows/release-doctor.yml';
const scriptPath = 'bin/check-release-environment';

/** The registry entry for an auth method, or none when the package is not published there. */
function buildEntry(
  registry: string,
  authMethod: RegistryAuthMethod | null,
  releaseEnvironment: string | null = null,
): IRegistryPublishingModel[] {
  return authMethod === null ? [] : [{ registry, authMethod, releaseEnvironment }];
}

/** The acme model whose TypeScript package is published to npm and whose Python package to PyPI. */
function buildPublishingModel(
  npm: IRegistryPublishingModel[],
  pypi: IRegistryPublishingModel[],
): ISdkModel {
  return {
    ...acmeModel,
    targetPackages: [
      {
        target: 'typescript',
        packageName: 'acme',
        directory: '.',
        releaseAssetPattern: null,
        registries: npm,
      },
      {
        target: 'python',
        packageName: 'acme',
        directory: '.',
        releaseAssetPattern: null,
        registries: pypi,
      },
    ],
  };
}

/** The model with both registries as the given auth methods, in no environment. */
function buildModel(
  npmAuth: RegistryAuthMethod | null,
  pypiAuth: RegistryAuthMethod | null,
): ISdkModel {
  return buildPublishingModel(buildEntry(npmRegistry, npmAuth), buildEntry(pypiRegistry, pypiAuth));
}

/** Lists the doctor's files, given the publish files the publishers wrote, as the build does. */
function listDoctorFiles(
  model: ISdkModel,
  publishers: readonly IRegistryPublisher[] = bothPublishers,
): IOutputFile[] {
  const publishFiles = publishers.flatMap((publisher) => publisher.listFiles(model));
  return releaseDoctorService.listFiles(model, publishers, publishFiles);
}

/** Reads one written file's text, for both publishers. */
function readFile(model: ISdkModel, path: string): string {
  const file = listDoctorFiles(model).find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

describe('ReleaseDoctorService (F39, task 582)', () => {
  it('writes the workflow, then the script, when a package is published', () => {
    const files = listDoctorFiles(buildModel(RegistryAuthMethod.token, null), [npmPublisher]);

    expect(files.map(({ path }) => path)).toEqual([workflowPath, scriptPath]);
  });

  it('writes nothing when no registry is published to: publish off, a skipped target, publish_packages: false', () => {
    expect(listDoctorFiles(buildModel(null, null))).toEqual([]);
    expect(listDoctorFiles(buildModel(null, null), [])).toEqual([]);
  });

  describe('the Docker image of an MCP server (M9 task 758)', () => {
    /** The model with a Docker image, whose login the workflow reads from a variable and a secret. */
    const withImage = (model: ISdkModel, releaseEnvironment: string | null = null): ISdkModel => ({
      ...model,
      typescriptTarget: {
        target: 'typescript',
        packageName: 'acme',
        mcpServer: {
          packageName: 'acme-mcp',
          isCodeToolEnabled: true,
          isDocsToolEnabled: true,
          isCloudflareWorkerGenerated: false,
          instructions: null,
          oauthResourceMetadata: null,
          oauthAuthorizationFlow: null,
          codePermissions: {
            isHttpGetAllowed: null,
            allowedMethodPatterns: null,
            blockedMethodPatterns: [],
          },
          docker: { imageName: 'acme/mcp', registry: 'docker.io', releaseEnvironment },
        },
      },
    });
    const publishers = [npmPublisher, new DockerRegistryPublisher()];

    it('checks the variable and the secret, each from where the workflow reads it', () => {
      const model = withImage(buildModel(RegistryAuthMethod.token, null));
      const [workflow, script] = listDoctorFiles(model, publishers);

      expect(workflow?.content).toContain(`        env:
          DOCKERHUB_TOKEN: \${{ secrets.DOCKERHUB_TOKEN }}
          DOCKERHUB_USERNAME: \${{ vars.DOCKERHUB_USERNAME }}
          NPM_TOKEN: \${{ secrets.NPM_TOKEN }}
`);
      expect(script?.content).toContain('The DOCKERHUB_TOKEN secret has not been set.');
      expect(script?.content).toContain(
        "The DOCKERHUB_USERNAME variable has not been set. Set it in this repository's variables or your organization's variables.",
      );
    });

    it('has a doctor also when npm needs no token, or is off', () => {
      for (const npm of [RegistryAuthMethod.oidc, null]) {
        const [workflow] = listDoctorFiles(withImage(buildModel(npm, null), 'release'), publishers);

        expect(workflow?.content).toContain('environment: "release"');
        expect(workflow?.content).toContain('vars.DOCKERHUB_USERNAME');
      }
      expect(listDoctorFiles(buildModel(null, null), publishers)).toEqual([]);
    });
  });

  it('a target whose own publishers write nothing gets no doctor, whatever another target publishes', () => {
    expect(listDoctorFiles(buildModel(null, RegistryAuthMethod.token), [npmPublisher])).toEqual([]);
  });

  it('passes each token secret to the script step, in name order, and checks them in the script', () => {
    const model = buildModel(RegistryAuthMethod.token, RegistryAuthMethod.token);

    expect(parse(readFile(model, workflowPath))).toEqual({
      name: 'Release Doctor',
      on: { pull_request: { branches: ['main'] }, workflow_dispatch: null },
      jobs: {
        release_doctor: {
          name: 'release doctor',
          'runs-on': 'ubuntu-latest',
          if: "github.event_name == 'workflow_dispatch' || startsWith(github.head_ref, 'release-please')",
          permissions: { contents: 'read' },
          steps: [
            { uses: 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803' },
            {
              name: 'Check release environment',
              run: 'bash ./bin/check-release-environment\n',
              env: {
                NPM_TOKEN: `\${{ secrets.NPM_TOKEN }}`,
                PYPI_TOKEN: `\${{ secrets.PYPI_TOKEN }}`,
              },
            },
          ],
        },
      },
    });
    const script = readFile(model, scriptPath);
    expect(script).toContain(`"\${NPM_TOKEN:-}"`);
    expect(script).toContain(`"\${PYPI_TOKEN:-}"`);
  });

  it('under OIDC checks nothing: the step has no env and the script has no variable (F39 acceptance 1)', () => {
    const model = buildModel(RegistryAuthMethod.oidc, null);

    expect(readFile(model, workflowPath)).not.toContain('env:');
    expect(readFile(model, workflowPath)).not.toContain('NPM_TOKEN');
    expect(readFile(model, scriptPath)).not.toContain('NPM_TOKEN');
  });

  it('checks only the token registry when one registry is OIDC and the other a token', () => {
    const script = readFile(
      buildModel(RegistryAuthMethod.oidc, RegistryAuthMethod.token),
      scriptPath,
    );

    expect(script).toContain('PYPI_TOKEN');
    expect(script).not.toContain('NPM_TOKEN');
  });

  it('runs the job in the environment of the token registries, as a quoted string', () => {
    const model = buildPublishingModel(
      buildEntry(npmRegistry, RegistryAuthMethod.token, 'production-release'),
      buildEntry(pypiRegistry, RegistryAuthMethod.token, 'production-release'),
    );
    const workflowText = readFile(model, workflowPath);

    expect(workflowText).toContain('    environment: "production-release"\n    if:');
    expect(parse(workflowText)).toMatchObject({
      jobs: { release_doctor: { environment: 'production-release' } },
    });
  });

  it('has no environment when the token registries name none, or when only an OIDC registry does', () => {
    const named = buildPublishingModel(
      buildEntry(npmRegistry, RegistryAuthMethod.oidc, 'production-release'),
      buildEntry(pypiRegistry, RegistryAuthMethod.token),
    );

    expect(readFile(buildModel(RegistryAuthMethod.token, null), workflowPath)).not.toContain(
      'environment:',
    );
    expect(readFile(named, workflowPath)).not.toContain('environment:');
  });

  it('refuses token registries that name different environments, naming them', () => {
    const model = buildPublishingModel(
      buildEntry(npmRegistry, RegistryAuthMethod.token, 'npm-release'),
      buildEntry(pypiRegistry, RegistryAuthMethod.token),
    );

    expect(() => listDoctorFiles(model)).toThrow(ReleaseDoctorEnvironmentConflictException);
    expect(() => listDoctorFiles(model)).toThrow(/'npm-release' and none/);
  });
});
