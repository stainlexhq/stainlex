import {
  type IRegistryPublishingModel,
  type ISdkModel,
  pypiRegistry,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { PypiRegistryPublisher } from './pypi.registry-publisher.js';

const { model: acmeModel } = await loadAcmeFixture();
const pypiRegistryPublisher = new PypiRegistryPublisher();
const workflowPath = '.github/workflows/publish-pypi.yml';
const scriptPath = 'bin/publish-pypi';

/** The acme model with its Python package published to the given registries. */
function publishing(registries: readonly IRegistryPublishingModel[]): ISdkModel {
  return {
    ...acmeModel,
    targetPackages: [
      {
        target: 'python',
        packageName: 'acme',
        directory: '.',
        releaseAssetPattern: null,
        registries,
      },
    ],
  };
}

/** The PyPI entry with the given auth method and environment. */
function pypiEntry(
  authMethod: RegistryAuthMethod,
  releaseEnvironment: string | null = null,
): IRegistryPublishingModel {
  return { registry: pypiRegistry, authMethod, releaseEnvironment };
}

/** Reads one written file's text. */
function readFile(model: ISdkModel, path: string): string {
  const file = pypiRegistryPublisher.listFiles(model).find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

describe('PypiRegistryPublisher (F39, task 580)', () => {
  it('names its registry pypi', () => {
    expect(pypiRegistryPublisher.registry).toBe('pypi');
  });

  it('writes the workflow, then the script, when the package is published to PyPI', () => {
    const files = pypiRegistryPublisher.listFiles(publishing([pypiEntry(RegistryAuthMethod.oidc)]));

    expect(files.map(({ path }) => path)).toEqual([workflowPath, scriptPath]);
  });

  it('writes nothing and checks nothing when the package is not published to PyPI', () => {
    const model = publishing([]);

    expect(pypiRegistryPublisher.listFiles(model)).toEqual([]);
    expect(pypiRegistryPublisher.listDoctorChecks(model)).toEqual([]);
  });

  it('under OIDC, requests id-token: write and passes no PYPI_TOKEN; the doctor checks nothing', () => {
    const model = publishing([pypiEntry(RegistryAuthMethod.oidc)]);
    const workflowText = readFile(model, workflowPath);

    expect(parse(workflowText)).toEqual({
      name: 'Publish PyPI',
      on: { workflow_dispatch: null, release: { types: ['published'] } },
      jobs: {
        publish: {
          name: 'publish',
          'runs-on': 'ubuntu-latest',
          permissions: { contents: 'read', 'id-token': 'write' },
          steps: [
            { uses: 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803' },
            {
              name: 'Install uv',
              uses: 'astral-sh/setup-uv@d4b2f3b6ecc6e67c4457f6d3e41ec42d3d0fcb86',
              with: { version: '0.9.13' },
            },
            { name: 'Publish to PyPI', run: 'bash ./bin/publish-pypi\n' },
          ],
        },
      },
    });
    expect(workflowText).not.toContain('PYPI_TOKEN');
    expect(pypiRegistryPublisher.listDoctorChecks(model)).toEqual([]);
  });

  it('with a token, passes PYPI_TOKEN from its secret, requests no id-token, and the doctor checks it', () => {
    const model = publishing([pypiEntry(RegistryAuthMethod.token)]);
    const workflowText = readFile(model, workflowPath);

    expect(parse(workflowText)).toMatchObject({
      jobs: {
        publish: {
          permissions: { contents: 'read' },
          steps: [
            { uses: 'actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803' },
            { name: 'Install uv' },
            {
              name: 'Publish to PyPI',
              run: 'bash ./bin/publish-pypi\n',
              env: { PYPI_TOKEN: `\${{ secrets.PYPI_TOKEN }}` },
            },
          ],
        },
      },
    });
    expect(workflowText).not.toContain('id-token');
    expect(pypiRegistryPublisher.listDoctorChecks(model)).toEqual([
      { registry: 'pypi', variableName: 'PYPI_TOKEN', releaseEnvironment: null },
    ]);
  });

  it('runs the job in release_environment when it is set, quoted so free text cannot change the workflow', () => {
    const environmentName = 'prod: eu #1';
    const model = publishing([pypiEntry(RegistryAuthMethod.oidc, environmentName)]);

    expect(parse(readFile(model, workflowPath))).toMatchObject({
      jobs: { publish: { environment: environmentName, 'runs-on': 'ubuntu-latest' } },
    });
    expect(readFile(publishing([pypiEntry(RegistryAuthMethod.oidc)]), workflowPath)).not.toContain(
      'environment:',
    );
  });

  it('pins every action by a full commit SHA and names no hosted Stainless piece', () => {
    const workflowText = readFile(publishing([pypiEntry(RegistryAuthMethod.token)]), workflowPath);

    expect(workflowText.match(/uses: \S+/g)).toEqual([
      'uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803',
      'uses: astral-sh/setup-uv@d4b2f3b6ecc6e67c4457f6d3e41ec42d3d0fcb86',
    ]);
    expect(workflowText).not.toMatch(/stainless/i);
  });

  it('writes a script that builds and publishes through uv, and names PYPI_TOKEN', () => {
    const scriptText = readFile(publishing([pypiEntry(RegistryAuthMethod.token)]), scriptPath);

    expect(scriptText.startsWith('#!/usr/bin/env bash\n')).toBe(true);
    expect(scriptText.split('\n')).toEqual(expect.arrayContaining(['uv build']));
    expect(scriptText).toContain('uv publish');
    expect(scriptText).toContain('PYPI_TOKEN');
    expect(scriptText).not.toMatch(/stainless/i);
  });
});
