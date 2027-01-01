import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';

const specYaml = [
  'openapi: 3.0.3',
  'info: { title: Cards, version: 1.0.0 }',
  'paths:',
  '  /cards:',
  '    get:',
  "      responses: { '204': { description: ok } }",
  '',
].join('\n');

/**
 * Builds the SDK model of a config with one TypeScript target.
 *
 * @param target - the target's line: its key and its settings.
 * @param codeflow - the value of `codeflow`.
 */
function build(target: string, codeflow = '{}'): Promise<IInlineBuild> {
  return buildInlineSdkModel(
    specYaml,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      `codeflow: ${codeflow}`,
      'targets:',
      `  ${target}`,
      'resources: { cards: { methods: { list: get /cards } } }',
      '',
    ].join('\n'),
  );
}

/** Lists the publishing findings as code, severity and key. */
function listFindings({ diagnostics }: IInlineBuild): ReadonlyArray<Array<string | undefined>> {
  return diagnostics
    .filter(({ code }) => /^(?:Publish|TypeScript)\//u.test(code))
    .map(({ code, severity, location }) => [code, severity, location.config?.keyPath]);
}

describe('the JSR publishing of the TypeScript package (F39)', () => {
  it('reads jsr: true as OIDC under the npm name, in the environment of codeflow', async () => {
    const built = await build(
      "typescript: { package_name: '@acme/sdk', publish: { jsr: true } }",
      '{ release_environment: release }',
    );

    expect(built.model.targetPackages[0]?.registries).toEqual([
      {
        registry: 'jsr',
        packageName: '@acme/sdk',
        authMethod: 'oidc',
        releaseEnvironment: 'release',
      },
    ]);
    expect(listFindings(built)).toEqual([]);
  });

  it('reads the object form, also from targets.node, and warns of no token of npm', async () => {
    const settings =
      "publish: { jsr: { package_name: '@acme/api', use_access_token: true, release_environment: jsr } }";

    for (const target of ['typescript', 'node']) {
      const built = await build(`${target}: { package_name: acme, ${settings} }`);
      expect(built.model.targetPackages[0]?.registries).toEqual([
        {
          registry: 'jsr',
          packageName: '@acme/api',
          authMethod: 'token',
          releaseEnvironment: 'jsr',
        },
      ]);
      expect(listFindings(built)).toEqual([]);
    }
  });

  it.each(['acme', '@Acme/sdk', '@acme/sdk_ts', '@acme/-sdk', '@a/sdk'])(
    'refuses the name %s, which JSR does not take, and publishes nothing there',
    async (name) => {
      const built = await build(
        `typescript: { package_name: '${name}', publish: { jsr: true, npm: { auth_method: oidc } } }`,
      );

      expect(built.model.targetPackages[0]?.registries.map(({ registry }) => registry)).toEqual([
        'npm',
      ]);
      expect(listFindings(built)).toEqual([
        [
          'Publish/JsrPackageNameInvalid',
          DiagnosticSeverity.error,
          'targets.typescript.publish.jsr',
        ],
      ]);
    },
  );

  it.each([
    ['jsr: false', 'typescript: { package_name: acme, publish: { jsr: false } }', '{}'],
    [
      'a skipped target',
      'typescript: { package_name: acme, skip: true, publish: { jsr: true } }',
      '{}',
    ],
    [
      'publish_packages: false',
      'typescript: { package_name: acme, publish: { jsr: true } }',
      '{ publish_packages: false }',
    ],
  ])('publishes nowhere and raises nothing with %s', async (_case, target, codeflow) => {
    const built = await build(target, codeflow);

    expect(built.model.targetPackages[0]?.registries).toEqual([]);
    expect(listFindings(built)).toEqual([]);
  });

  it('leaves the MCP server to npm', async () => {
    const built = await build(
      "typescript: { package_name: '@acme/sdk', publish: { jsr: true, npm: true }, options: { mcp_server: true } }",
    );

    expect(
      built.model.targetPackages.map(({ registries }) =>
        registries.map(({ registry }) => registry),
      ),
    ).toEqual([['npm', 'jsr'], ['npm']]);
  });
});
