import { describe, expect, it } from 'vitest';

import { ArrayFormat } from '../enums/array-format.enum.js';
import { NestedFormat } from '../enums/nested-format.enum.js';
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
 * Builds the SDK model of a config with extra top-level lines and extra `targets` entries.
 *
 * @param extraLines - lines before `targets`, such as `client_settings:`.
 * @param targetLines - the `targets` entries beyond TypeScript, each indented two spaces.
 * @returns the model and every finding.
 */
function buildWith(
  extraLines: readonly string[],
  targetLines: readonly string[],
): Promise<IInlineBuild> {
  const configYaml = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    ...extraLines,
    'targets:',
    '  typescript: { package_name: acme }',
    ...targetLines,
    'resources:',
    '  cards:',
    '    methods:',
    '      list: get /cards',
    '',
  ].join('\n');
  return buildInlineSdkModel(specYaml, configYaml);
}

describe('the Python and Go target option models (task 320)', () => {
  it('carries every F22 option from the config to the Python model', async () => {
    const { model } = await buildWith(
      [
        'client_settings:',
        '  python:',
        '    default_http_limits: { max_connections: 50, max_keepalive_connections: 10, keepalive_expiry: 2.5 }',
        'settings:',
        '  python: { license_classifier: "License :: OSI Approved :: MIT License" }',
      ],
      [
        '  python:',
        '    package_name: acme_sdk',
        '    project_name: acme-sdk',
        '    options:',
        '      use_uv: true',
        '      use_eager_iterables: false',
        "      python_version_range: '>=3.10'",
        '      websockets_extra_name: ws',
        '      standardwebhooks_extra_name: hooks',
      ],
    );

    expect(model.pythonTarget).toEqual({
      target: 'python',
      packageName: 'acme_sdk',
      projectName: 'acme-sdk',
      repositorySlug: null,
      useUv: true,
      useEagerIterables: false,
      pythonVersionRange: '>=3.10',
      websocketsExtraName: 'ws',
      standardwebhooksExtraName: 'hooks',
      licenseClassifier: 'License :: OSI Approved :: MIT License',
      defaultHttpLimits: { maxConnections: 50, maxKeepaliveConnections: 10, keepaliveExpiry: 2.5 },
    });
  });

  it('carries every F23 option from the config to the Go model', async () => {
    const { model } = await buildWith(
      [],
      [
        '  go:',
        '    package_name: acme',
        '    module_path: github.com/acme/acme-go',
        '    production_repo: acme/acme-go#main',
        '    options:',
        '      go_module_path_override: github.com/acme/override',
        '      option_package_name: option',
        '      client_name: Acme',
        "      go_language_version: '1.23'",
        '      code_style: v2_migration',
        '      enable_v2: true',
        '      union_property_getters: true',
        '      subtle_union_naming: false',
        '      remove_params_suffix: true',
        '      path_param_encoding: false',
        '      escape_html_in_json: true',
        '      nullable_map_items: true',
        '      back_compat_options_field_name: false',
      ],
    );

    expect(model.goTarget).toEqual({
      target: 'go',
      packageName: 'acme',
      modulePath: 'github.com/acme/acme-go',
      productionRepo: 'acme/acme-go#main',
      repositorySlug: 'acme/acme-go',
      goModulePathOverride: 'github.com/acme/override',
      optionPackageName: 'option',
      clientName: 'Acme',
      goLanguageVersion: '1.23',
      codeStyle: 'v2_migration',
      enableV2: true,
      unionPropertyGetters: true,
      subtleUnionNaming: false,
      removeParamsSuffix: true,
      pathParamEncoding: false,
      escapeHtmlInJson: true,
      nullableMapItems: true,
      backCompatOptionsFieldName: false,
    });
  });

  it('applies no default: a key the config leaves out stays absent, and no repository resolves', async () => {
    const { model } = await buildWith(
      [],
      ['  python:', '    package_name: acme_sdk', '  go:', '    package_name: acme'],
    );
    const setValues = (target: object | null): unknown[] =>
      Object.values(target ?? {}).filter((value) => value !== undefined);

    expect(setValues(model.pythonTarget)).toEqual(['python', 'acme_sdk', null]);
    expect(setValues(model.goTarget)).toEqual(['go', 'acme', null]);
  });

  it.each([
    { edition: 'go.2025-10-08', nullableMapItems: undefined },
    { edition: 'go.2026-2-3', nullableMapItems: undefined },
    { edition: 'go.2026-03-10', nullableMapItems: undefined },
    { edition: 'go.2026-04-15', nullableMapItems: true },
  ])(
    '$edition resolves nullable_map_items to $nullableMapItems and sets no default timeout (M5b task 444)',
    async ({ edition, nullableMapItems }) => {
      const baseline = await buildWith([], ['  go:', '    package_name: acme']);
      const { model } = await buildWith(
        [],
        ['  go:', '    package_name: acme', `    edition: ${edition}`],
      );

      expect(model.goTarget?.nullableMapItems).toBe(nullableMapItems);
      expect(model.client.timeoutMs).toBe(baseline.model.client.timeoutMs);
    },
  );

  it('go.2026-04-15 lets an explicit nullable_map_items: false opt out', async () => {
    const { model } = await buildWith(
      [],
      [
        '  go:',
        '    package_name: acme',
        '    edition: go.2026-04-15',
        '    options: { nullable_map_items: false }',
      ],
    );

    expect(model.goTarget?.nullableMapItems).toBe(false);
  });

  it('keeps the options of a target that names no package_name', async () => {
    const { model } = await buildWith(
      [],
      ['  python:', '    options: { use_uv: true }', '  go:', '    options: { client_name: Acme }'],
    );

    expect(model.pythonTarget).toMatchObject({ target: 'python', useUv: true });
    expect(model.pythonTarget?.packageName).toBeUndefined();
    expect(model.goTarget).toMatchObject({ target: 'go', clientName: 'Acme' });
    expect(model.goTarget?.packageName).toBeUndefined();
  });

  it('models no skipped target', async () => {
    const { model } = await buildWith(
      [],
      [
        '  python:',
        '    skip: true',
        '    package_name: acme_sdk',
        '  go:',
        '    skip: true',
        '    package_name: acme',
      ],
    );

    expect(model.pythonTarget).toBeNull();
    expect(model.goTarget).toBeNull();
  });

  it('leaves TypeScript unchanged: no Python or Go model, and the same target packages', async () => {
    const { model } = await buildWith([], []);

    expect(model.pythonTarget).toBeNull();
    expect(model.goTarget).toBeNull();
    expect(model.targetPackages).toEqual([
      { target: 'typescript', packageName: 'acme', registries: [] },
    ]);
  });

  it('fills no per-target query default yet: the Python and Go entries wait for task 307', async () => {
    const { model } = await buildWith(
      [],
      ['  python:', '    package_name: acme_sdk', '  go:', '    package_name: acme'],
    );

    expect(model.querySettings).toEqual({
      arrayFormat: ArrayFormat.comma,
      nestedFormat: NestedFormat.brackets,
      targetDefaults: [],
    });
  });
});

describe('organization.github_org in the Python and Go repository (task 1374, F37)', () => {
  /**
   * Builds the SDK model of a config whose organisation names a GitHub organisation.
   *
   * @param productionRepoLine - the `production_repo` line of both targets, or none.
   * @param githubOrg - the organisation's `github_org`.
   * @returns the model and every finding.
   */
  function buildWithGithubOrg(
    productionRepoLine: string | null,
    githubOrg = 'plastic-labs',
  ): Promise<IInlineBuild> {
    const repoLines = productionRepoLine === null ? [] : [`    ${productionRepoLine}`];
    const configYaml = [
      `organization: { name: honcho, github_org: '${githubOrg}' }`,
      'environments: { production: https://api.acme.example }',
      'targets:',
      '  python:',
      '    package_name: honcho_core',
      ...repoLines,
      '  go:',
      '    package_name: honcho',
      ...repoLines,
      'resources:',
      '  cards:',
      '    methods:',
      '      list: get /cards',
      '',
    ].join('\n');
    return buildInlineSdkModel(specYaml, configYaml);
  }

  it('keeps a production_repo that names its organisation: it wins over github_org', async () => {
    const { model } = await buildWithGithubOrg('production_repo: other-org/honcho-python-core');

    expect(model.pythonTarget?.productionRepo).toBe('other-org/honcho-python-core');
    expect(model.goTarget?.productionRepo).toBe('other-org/honcho-python-core');
    expect(model.pythonTarget?.repositorySlug).toBe('other-org/honcho-python-core');
    expect(model.goTarget?.repositorySlug).toBe('other-org/honcho-python-core');
  });

  it('files a bare production_repo, with its #branch, under github_org', async () => {
    const { model } = await buildWithGithubOrg('production_repo: honcho-python-core#next');

    expect(model.pythonTarget?.productionRepo).toBe('plastic-labs/honcho-python-core#next');
    expect(model.goTarget?.productionRepo).toBe('plastic-labs/honcho-python-core#next');
    expect(model.pythonTarget?.repositorySlug).toBe('plastic-labs/honcho-python-core');
    expect(model.goTarget?.repositorySlug).toBe('plastic-labs/honcho-python-core');
  });

  it('derives no repository from github_org alone', async () => {
    const { model } = await buildWithGithubOrg(null);

    expect(model.pythonTarget?.productionRepo).toBeUndefined();
    expect(model.goTarget?.productionRepo).toBeUndefined();
    expect(model.pythonTarget?.repositorySlug).toBeNull();
    expect(model.goTarget?.repositorySlug).toBeNull();
  });

  it('treats an empty github_org as unset: a bare production_repo then names no repository (R44)', async () => {
    const { model } = await buildWithGithubOrg('production_repo: honcho-python-core', '');

    expect(model.pythonTarget?.productionRepo).toBeUndefined();
    expect(model.goTarget?.productionRepo).toBeUndefined();
    expect(model.pythonTarget?.repositorySlug).toBeNull();
    expect(model.goTarget?.repositorySlug).toBeNull();
  });

  it.each(['a\\b/c', "'c:/x'", '../x', 'acme/..'])(
    'resolves no repository from %s, which names none (R45)',
    async (productionRepo) => {
      const { model } = await buildWithGithubOrg(`production_repo: ${productionRepo}`);

      expect(model.pythonTarget?.repositorySlug).toBeNull();
      expect(model.goTarget?.repositorySlug).toBeNull();
    },
  );
});

/**
 * Builds the SDK model of a config whose `targets` block is exactly the given lines.
 *
 * @param targetLines - the `targets` entries, each indented two spaces.
 * @returns the model and every finding.
 */
function buildTargets(targetLines: readonly string[]): Promise<IInlineBuild> {
  const configYaml = [
    'organization: { name: acme }',
    'environments: { production: https://api.acme.example }',
    'targets:',
    ...targetLines,
    'resources:',
    '  cards:',
    '    methods:',
    '      list: get /cards',
    '',
  ].join('\n');
  return buildInlineSdkModel(specYaml, configYaml);
}

/** The MCP server model of `mcp_server: true` for the `acme` package (mcp.md defaults). */
const defaultMcpServer = {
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
  docker: null,
};

describe('the TypeScript target and its MCP server options (M8 task 706)', () => {
  it('gives every default for mcp_server: true', async () => {
    const { model } = await buildTargets([
      '  typescript: { package_name: acme, options: { mcp_server: true } }',
    ]);

    expect(model.typescriptTarget).toEqual({
      target: 'typescript',
      packageName: 'acme',
      mcpServer: defaultMcpServer,
    });
  });

  it('maps every key of the object form', async () => {
    const { model } = await buildTargets([
      '  typescript:',
      '    package_name: acme',
      '    options:',
      '      mcp_server:',
      '        package_name: acme-tools',
      '        enable_code_tool: false',
      '        enable_docs_tool: false',
      '        generate_cloudflare_worker: true',
      '        instructions: Use the cards tools.',
      '        oauth_resource_metadata:',
      '          authorization_servers: [https://auth.acme.example]',
      '          scopes_supported: [cards.read]',
      '        oauth_authorization_flow:',
      '          token_url: https://auth.acme.example/token',
      '          authorization_url: https://auth.acme.example/authorize',
      '          scopes: [cards.read, cards.write]',
      '        code_exec_permissions:',
      '          allow_http_gets: true',
      "          allowed_methods: ['^cards']",
      "          blocked_methods: ['delete$']",
      '        publish:',
      '          docker: { image_name: acme/acme-mcp, registry: ghcr.io, release_environment: docker }',
    ]);

    expect(model.typescriptTarget?.mcpServer).toEqual({
      packageName: 'acme-tools',
      isCodeToolEnabled: false,
      isDocsToolEnabled: false,
      isCloudflareWorkerGenerated: true,
      instructions: 'Use the cards tools.',
      oauthResourceMetadata: {
        authorizationServers: ['https://auth.acme.example'],
        scopesSupported: ['cards.read'],
      },
      oauthAuthorizationFlow: {
        tokenUrl: 'https://auth.acme.example/token',
        authorizationUrl: 'https://auth.acme.example/authorize',
        scopes: ['cards.read', 'cards.write'],
      },
      codePermissions: {
        isHttpGetAllowed: true,
        allowedMethodPatterns: ['^cards'],
        blockedMethodPatterns: ['delete$'],
      },
      docker: { imageName: 'acme/acme-mcp', registry: 'ghcr.io', releaseEnvironment: 'docker' },
    });
  });

  it('gives null when allowed_methods is unset, and docker.io for an image named by a string', async () => {
    const { model } = await buildTargets([
      '  typescript:',
      '    package_name: acme',
      '    options:',
      '      mcp_server:',
      "        code_exec_permissions: { blocked_methods: ['delete$'] }",
      '        publish: { docker: acme/acme-mcp }',
    ]);

    expect(model.typescriptTarget?.mcpServer?.codePermissions).toEqual({
      isHttpGetAllowed: null,
      allowedMethodPatterns: null,
      blockedMethodPatterns: ['delete$'],
    });
    expect(model.typescriptTarget?.mcpServer?.docker).toEqual({
      imageName: 'acme/acme-mcp',
      registry: 'docker.io',
      releaseEnvironment: null,
    });
  });

  it.each([
    '  typescript: { package_name: acme }',
    '  typescript: { package_name: acme, options: { mcp_server: false } }',
  ])('gives mcpServer: null when mcp_server is absent or false (%s)', async (typescriptLine) => {
    const { model } = await buildTargets([typescriptLine]);

    expect(model.typescriptTarget).toEqual({
      target: 'typescript',
      packageName: 'acme',
      mcpServer: null,
    });
  });

  it('models no skipped TypeScript target', async () => {
    const { model } = await buildTargets([
      '  typescript: { skip: true }',
      '  python: { package_name: acme }',
    ]);

    expect(model.typescriptTarget).toBeNull();
  });

  it('reads mcp_server under targets.node', async () => {
    const { model } = await buildTargets([
      '  node: { package_name: acme, options: { mcp_server: true } }',
    ]);

    expect(model.typescriptTarget?.mcpServer).toEqual(defaultMcpServer);
  });
});
