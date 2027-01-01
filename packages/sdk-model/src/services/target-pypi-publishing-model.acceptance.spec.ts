import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { pypiRegistry } from '../constants/package-registries.constant.js';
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
 * Builds the SDK model of a config whose Python target has the given extra lines.
 *
 * @param pythonLines - the lines under `targets.python`, each indented four spaces.
 * @returns the model and every finding.
 */
function buildWithPython(pythonLines: readonly string[]): Promise<IInlineBuild> {
  const configYaml = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'targets:',
    '  python:',
    '    package_name: acme',
    ...pythonLines,
    'resources:',
    '  cards:',
    '    methods:',
    '      list: get /cards',
    '',
  ].join('\n');
  return buildInlineSdkModel(specYaml, configYaml, ['python']);
}

/** Lists the PyPI publishing findings as code, severity, config key and target. */
function listPublishingFindings(
  build: IInlineBuild,
): ReadonlyArray<Array<string | null | undefined>> {
  return build.diagnostics
    .filter(({ code }) => ['Python/PublishingWithoutOIDC', 'Publish/OidcRequiresUv'].includes(code))
    .map(({ code, severity, location, target }) => [
      code,
      severity,
      location.config?.keyPath,
      target,
    ]);
}

/** The PyPI entry of the Python package. */
function readRegistries(build: IInlineBuild): unknown {
  return build.model.targetPackages.find(({ target }) => target === 'python')?.registries;
}

describe('the PyPI publishing of the Python package (F39, task 580)', () => {
  it('reads publish.pypi: true as an api-token publish and warns it is not OIDC', async () => {
    const build = await buildWithPython(['    publish: { pypi: true }']);

    expect(readRegistries(build)).toEqual([
      { registry: pypiRegistry, authMethod: RegistryAuthMethod.token, releaseEnvironment: null },
    ]);
    expect(listPublishingFindings(build)).toEqual([
      [
        'Python/PublishingWithoutOIDC',
        DiagnosticSeverity.warning,
        'targets.python.publish.pypi',
        'python',
      ],
    ]);
  });

  it('reads auth_method: api-token and release_environment', async () => {
    const build = await buildWithPython([
      '    publish:',
      '      pypi:',
      '        auth_method: api-token',
      '        release_environment: production-release',
    ]);

    expect(readRegistries(build)).toEqual([
      {
        registry: pypiRegistry,
        authMethod: RegistryAuthMethod.token,
        releaseEnvironment: 'production-release',
      },
    ]);
    expect(listPublishingFindings(build).map(([code]) => code)).toEqual([
      'Python/PublishingWithoutOIDC',
    ]);
  });

  it.each([
    ['edition python.2025-11-20', ['    edition: python.2025-11-20']],
    ['use_uv: true', ['    options: { use_uv: true }']],
    ['both', ['    edition: python.2025-11-20', '    options: { use_uv: true }']],
  ])('OIDC on an SDK that uses uv (%s) raises nothing', async (_name, uvLines) => {
    const build = await buildWithPython([
      ...uvLines,
      '    publish: { pypi: { auth_method: oidc } }',
    ]);

    expect(readRegistries(build)).toEqual([
      { registry: pypiRegistry, authMethod: RegistryAuthMethod.oidc, releaseEnvironment: null },
    ]);
    expect(build.model.pythonTarget?.useUv).toBe(true);
    expect(listPublishingFindings(build)).toEqual([]);
  });

  it.each([
    ['no edition and no use_uv', []],
    ['edition python.2025-10-08', ['    edition: python.2025-10-08']],
    [
      'edition python.2025-11-20 opted out with use_uv: false',
      ['    edition: python.2025-11-20', '    options: { use_uv: false }'],
    ],
  ])(
    'OIDC on an SDK that does not use uv (%s) is Publish/OidcRequiresUv',
    async (_name, uvLines) => {
      const build = await buildWithPython([
        ...uvLines,
        '    publish: { pypi: { auth_method: oidc } }',
      ]);

      expect(listPublishingFindings(build)).toEqual([
        [
          'Publish/OidcRequiresUv',
          DiagnosticSeverity.error,
          'targets.python.publish.pypi.auth_method',
          'python',
        ],
      ]);
    },
  );

  it.each([[['    publish: { pypi: false }']], [[]]])(
    'lists no registry and raises nothing when PyPI publishing is off or absent: %j',
    async (publishLines) => {
      const build = await buildWithPython(publishLines);

      expect(readRegistries(build)).toEqual([]);
      expect(listPublishingFindings(build)).toEqual([]);
    },
  );

  it.each([
    ['oidc, no uv', '{ auth_method: oidc }'],
    ['api-token', 'true'],
  ])(
    'a skipped Python target (%s) lists no registry and raises no publishing finding',
    async (_name, pypiSetting) => {
      const build = await buildWithPython([
        '    skip: true',
        `    publish: { pypi: ${pypiSetting} }`,
      ]);

      expect(readRegistries(build)).toEqual([]);
      expect(build.model.pythonTarget).toBeNull();
      expect(listPublishingFindings(build)).toEqual([]);
    },
  );

  it.each([
    ['the deprecated key alone', [], 'acme-cards'],
    ['project_name beside it', ['    project_name: acme-sdk'], 'acme-sdk'],
  ])(
    'reads publish.pypi.package_name, the deprecated project_name, with a Warning: %s',
    async (_case, nameLines, expectedName) => {
      const build = await buildWithPython([
        ...nameLines,
        '    publish: { pypi: { package_name: acme-cards } }',
      ]);

      expect(build.model.pythonTarget?.projectName).toBe(expectedName);
      expect(
        build.diagnostics
          .filter(({ code }) => code === 'Python/PyPiPackageNameDeprecated')
          .map(({ severity, location }) => [severity, location.config?.keyPath]),
      ).toEqual([[DiagnosticSeverity.warning, 'targets.python.publish.pypi.package_name']]);
    },
  );
});
