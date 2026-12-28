import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { npmRegistry } from '../constants/package-registries.constant.js';
import { RegistryAuthMethod } from '../enums/registry-auth-method.enum.js';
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
 * Builds the SDK model of a config whose TypeScript target has the given `publish` lines.
 *
 * @param publishLines - the lines under `targets.typescript.publish`, each indented six spaces.
 * @param extraTargetLine - one more line under `targets.typescript`, indented four spaces.
 * @returns the model and every finding.
 */
function buildWithPublish(
  publishLines: readonly string[],
  extraTargetLine?: string,
): Promise<IInlineBuild> {
  const configYaml = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'targets:',
    '  typescript:',
    '    package_name: acme',
    ...(extraTargetLine === undefined ? [] : [extraTargetLine]),
    ...(publishLines.length === 0 ? [] : ['    publish:', ...publishLines]),
    'resources:',
    '  cards:',
    '    methods:',
    '      list: get /cards',
    '',
  ].join('\n');
  return buildInlineSdkModel(specYaml, configYaml);
}

/** Lists the `TypeScript/PublishingWithoutOIDC` findings as code, severity, key and target. */
function listOidcWarnings(build: IInlineBuild): ReadonlyArray<Array<string | null | undefined>> {
  return build.diagnostics
    .filter(({ code }) => code === 'TypeScript/PublishingWithoutOIDC')
    .map(({ code, severity, location, target }) => [
      code,
      severity,
      location.config?.keyPath,
      target,
    ]);
}

describe('the npm publishing of the TypeScript package (F39, task 579)', () => {
  it('reads publish.npm: true as an access-token publish and warns it is not OIDC', async () => {
    const build = await buildWithPublish(['      npm: true']);

    expect(build.model.targetPackages).toEqual([
      {
        target: 'typescript',
        packageName: 'acme',
        directory: '.',
        releaseAssetPattern: null,
        registries: [
          {
            registry: npmRegistry,
            authMethod: RegistryAuthMethod.token,
            releaseEnvironment: null,
          },
        ],
      },
    ]);
    expect(listOidcWarnings(build)).toEqual([
      [
        'TypeScript/PublishingWithoutOIDC',
        DiagnosticSeverity.warning,
        'targets.typescript.publish.npm',
        'typescript',
      ],
    ]);
  });

  it('reads auth_method: oidc and release_environment, and raises no warning', async () => {
    const build = await buildWithPublish([
      '      npm:',
      '        auth_method: oidc',
      '        release_environment: production-release',
    ]);

    expect(build.model.targetPackages[0]?.registries).toEqual([
      {
        registry: npmRegistry,
        authMethod: RegistryAuthMethod.oidc,
        releaseEnvironment: 'production-release',
      },
    ]);
    expect(listOidcWarnings(build)).toEqual([]);
  });

  it('reads auth_method: access-token as a token publish, with the warning', async () => {
    const build = await buildWithPublish(['      npm: { auth_method: access-token }']);

    expect(build.model.targetPackages[0]?.registries).toEqual([
      {
        registry: npmRegistry,
        authMethod: RegistryAuthMethod.token,
        releaseEnvironment: null,
      },
    ]);
    expect(listOidcWarnings(build)).toHaveLength(1);
  });

  it.each([[['      npm: false']], [[]]])(
    'lists no registry and raises nothing when npm publishing is off or absent: %j',
    async (publishLines) => {
      const build = await buildWithPublish(publishLines);

      expect(build.model.targetPackages[0]?.registries).toEqual([]);
      expect(listOidcWarnings(build)).toEqual([]);
    },
  );

  it('lists no registry and raises no warning for a skipped TypeScript target', async () => {
    const build = await buildWithPublish(['      npm: true'], '    skip: true');

    expect(build.model.targetPackages[0]?.registries).toEqual([]);
    expect(listOidcWarnings(build)).toEqual([]);
  });

  it('locates the warning at targets.node.publish.npm when the config writes the deprecated target', async () => {
    const configYaml = [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      'targets:',
      '  node: { package_name: acme, publish: { npm: true } }',
      'resources:',
      '  cards:',
      '    methods:',
      '      list: get /cards',
      '',
    ].join('\n');
    const build = await buildInlineSdkModel(specYaml, configYaml);

    expect(listOidcWarnings(build)).toEqual([
      [
        'TypeScript/PublishingWithoutOIDC',
        DiagnosticSeverity.warning,
        'targets.node.publish.npm',
        'typescript',
      ],
    ]);
  });
});
