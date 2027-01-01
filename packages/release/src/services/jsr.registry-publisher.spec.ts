import {
  type IRegistryPublishingModel,
  type ISdkModel,
  jsrRegistry,
  PackageManager,
  RegistryAuthMethod,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { loadAcmeFixture } from '../../../artefacts/src/services/acme-fixture.spec-support.js';
import { JsrRegistryPublisher } from './jsr.registry-publisher.js';

const { model: acmeModel } = await loadAcmeFixture();
const jsrRegistryPublisher = new JsrRegistryPublisher();
const workflowPath = '.github/workflows/publish-jsr.yml';

/**
 * The acme model with its TypeScript package published to JSR, or nowhere.
 *
 * @param jsr - what differs from OIDC publishing with no environment, or `null` for no JSR.
 */
function publishing(jsr: Partial<IRegistryPublishingModel> | null): ISdkModel {
  return {
    ...acmeModel,
    client: { ...acmeModel.client, packageManager: PackageManager.pnpm },
    targetPackages: [
      {
        target: 'typescript',
        packageName: 'acme',
        directory: '.',
        releaseAssetPattern: null,
        registries:
          jsr === null
            ? []
            : [
                {
                  registry: jsrRegistry,
                  packageName: '@acme/sdk',
                  authMethod: RegistryAuthMethod.oidc,
                  releaseEnvironment: null,
                  ...jsr,
                },
              ],
      },
    ],
  };
}

/** Reads one written file's text. */
function readFile(model: ISdkModel, path: string): string {
  return jsrRegistryPublisher.listFiles(model).find((file) => file.path === path)?.content ?? '';
}

describe('JsrRegistryPublisher (F39)', () => {
  it('writes the workflow, the script and jsr.json, and nothing when JSR publishing is off', () => {
    expect(jsrRegistryPublisher.listFiles(publishing({})).map(({ path }) => path)).toEqual([
      workflowPath,
      'bin/publish-jsr',
      'jsr.json',
    ]);
    expect(jsrRegistryPublisher.listFiles(publishing(null))).toEqual([]);
    expect(jsrRegistryPublisher.listDoctorChecks(publishing(null))).toEqual([]);
  });

  it('under OIDC, requests id-token: write and passes no JSR_TOKEN; the doctor checks nothing', () => {
    const model = publishing({});

    expect(parse(readFile(model, workflowPath))).toMatchObject({
      name: 'Publish JSR',
      on: { workflow_dispatch: null, release: { types: ['published'] } },
      jobs: { publish: { permissions: { contents: 'read', 'id-token': 'write' } } },
    });
    expect(readFile(model, workflowPath)).not.toMatch(/JSR_TOKEN|environment:/u);
    expect(jsrRegistryPublisher.listDoctorChecks(model)).toEqual([]);
  });

  it('with a token, passes JSR_TOKEN from its secret in the environment, and the doctor checks it', () => {
    const model = publishing({
      authMethod: RegistryAuthMethod.token,
      releaseEnvironment: 'release: "x"',
    });

    const workflow: unknown = parse(readFile(model, workflowPath));
    expect(workflow).toMatchObject({
      jobs: { publish: { environment: 'release: "x"', permissions: { contents: 'read' } } },
    });
    expect(readFile(model, workflowPath)).toContain(`JSR_TOKEN: \${{ secrets.JSR_TOKEN }}`);
    expect(readFile(model, workflowPath)).not.toContain('id-token');
    expect(jsrRegistryPublisher.listDoctorChecks(model)).toEqual([
      { registry: 'jsr', variableName: 'JSR_TOKEN', releaseEnvironment: 'release: "x"' },
    ]);
  });

  it('pins every action by a full commit SHA, and installs with the package manager of the SDK', () => {
    const workflow = readFile(publishing({}), workflowPath);
    const actions = [...workflow.matchAll(/uses: (\S+)/gu)].map(([, action]) => action);

    expect(actions).toHaveLength(2);
    for (const action of actions) {
      expect(action).toMatch(/@[0-9a-f]{40}$/u);
    }
    expect(workflow).toContain('npm install --global pnpm');
    expect(workflow).toContain('pnpm install\n');
  });

  it('names the package in jsr.json and leaves its version to the script', () => {
    expect(JSON.parse(readFile(publishing({}), 'jsr.json'))).toEqual({
      name: '@acme/sdk',
      exports: './src/index.ts',
      publish: { include: ['CHANGELOG.md', 'LICENSE', 'README.md', 'jsr.json', 'src'] },
    });
  });
});
