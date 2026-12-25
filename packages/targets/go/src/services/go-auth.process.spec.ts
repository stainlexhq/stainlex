import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildClientCoreModel, buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const goTestsDirectory = fileURLToPath(new URL('../../test/go-tests/', import.meta.url));
const fixturesDirectory = join(repositoryRoot, 'packages/conformance/fixtures');
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());

/**
 * The go target the auth fixtures are given, in place of their TypeScript one. Their edition turns
 * per-endpoint security on; contract 4, every credential on every request, is tested with it off.
 */
const goTargetBlock = (surfaceOptions: string, isPerEndpointSecurity: boolean): string =>
  `${isPerEndpointSecurity ? '' : 'settings:\n  per_endpoint_security: false\n'}targets:\n  go: { package_name: authco, options: { go_module_path_override: conformance.invalid/authco-go${surfaceOptions} } }\n`;

/** The notes spec with a basic scheme, and a config that supplies it. */
const basicSpec = `openapi: 3.0.3
info: { title: Notes API, version: 1.0.0 }
paths:
  /notes/{note_id}:
    get:
      operationId: getNote
      parameters:
        - { name: note_id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The note.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Note' }
components:
  schemas:
    Note:
      type: object
      required: [id]
      properties:
        id: { type: string }
  securitySchemes:
    BasicAuth: { type: http, scheme: basic__AUTH__ }
security:
  - BasicAuth: []
`;

/** The config that supplies the basic scheme's username and password. */
const basicConfig = `organization: { name: basicco }
client_settings:
  opts:
    username: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: username } }
    password: { type: string, nullable: true, auth: { security_scheme: BasicAuth, role: password } }
environments:
  production: https://api.notes.invalid
resources:
  notes:
    models:
      note: Note
    methods:
      retrieve: get /notes/{note_id}
targets:
  go: { package_name: basicco, options: { go_module_path_override: conformance.invalid/basicco-go, enable_v2: true } }
`;

/**
 * Writes files under a directory.
 *
 * @param directory - the SDK's root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('Go authentication, OAuth and idempotency (M5c task 458)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-auth-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds a fixture's SDK on the Go target, vets it and runs the Go tests beside it.
   *
   * @param fixtureName - a conformance fixture; its TypeScript target is replaced by Go.
   * @param targetBlock - the config's tail in place of its targets, from `goTargetBlock`.
   * @param testFiles - the Go tests copied beside the SDK, from `test/go-tests/`.
   * @param editConfig - changes the fixture's config before the SDK is built; none by default.
   * @returns the written files.
   */
  async function writeAndTest(
    fixtureName: string,
    targetBlock: string,
    testFiles: readonly string[],
    editConfig: (config: string) => string = (config) => config,
  ): Promise<readonly IOutputFile[]> {
    requireGoModuleCache(repositoryRoot);
    const fixture = join(fixturesDirectory, fixtureName);
    const configDirectory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(configDirectory, 'openapi.yml'), readFileSync(join(fixture, 'openapi.yml')));
    const config = editConfig(
      readFileSync(join(fixture, 'stainless.yml'), 'utf8')
        .replace(/\r\n/g, '\n')
        .replace(/targets:[\s\S]*$/, targetBlock),
    );
    writeFileSync(join(configDirectory, 'stainless.yml'), config);
    const model = await buildFixtureModel(configDirectory, ['go']);
    expect(goWriter.inspect(model).shapes).toEqual([]);
    const files = await goWriter.write(model, context);
    const directory = mkdtempSync(join(root, 'sdk-'));
    writeTree(directory, files);
    for (const name of testFiles) {
      writeFileSync(join(directory, name), readFileSync(join(goTestsDirectory, name), 'utf8'));
    }
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await runGoOffline(directory, ['vet', './...']);
    await runGoOffline(directory, ['test', '-count=1', '.']);
    return files;
  }

  it(
    'sends a header key, a bearer token and a query key on every request (auth)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const files = await writeAndTest('auth', goTargetBlock(', enable_v2: true', false), [
        'auth_helper_test.go',
        'auth_test.go',
      ]);
      const requestOption = files.find(({ path }) => path === 'option/requestoption.go')?.content;

      expect(requestOption).toContain('r.Apply(WithHeader("X-Api-Key", r.APIKey))');
      expect(requestOption).toContain('r.Apply(WithQuery("api_key", *r.QueryKey))');
      expect(files.some(({ path }) => path === 'option/oauth.go')).toBe(false);
      expect(files.some(({ path }) => path === 'internal/requestconfig/idempotency.go')).toBe(
        false,
      );
    },
  );

  it(
    'sends each operation only the credentials of its first set alternative, else fails before sending (auth, per-endpoint security, M5c task 458-P)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const files = await writeAndTest('auth', goTargetBlock(', enable_v2: true', true), [
        'auth_helper_test.go',
        'auth_per_endpoint_test.go',
      ]);
      const records = files.find(({ path }) => path === 'record.go')?.content;

      expect(records).toContain(
        'opts = append(opts, requestconfig.WithSecurity(requestconfig.SecurityAlternative{}, requestconfig.SecurityAlternative{"ApiKeyAuth": nil}))',
      );
      expect(
        files.find(({ path }) => path === 'internal/requestconfig/security.go')?.content,
      ).toMatchSnapshot('internal/requestconfig/security.go');
    },
  );

  it(
    'sends an OAuth-only operation its token and nothing else, with the alternative scopes (auth-oauth, per-endpoint security, M5c task 458-P)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const files = await writeAndTest('auth-oauth', goTargetBlock(', enable_v2: true', true), [
        'auth_helper_test.go',
        'auth_oauth_helper_test.go',
        'auth_oauth_per_endpoint_test.go',
      ]);

      expect(files.find(({ path }) => path === 'record.go')?.content).toContain(
        'requestconfig.WithSecurity(requestconfig.SecurityAlternative{"OAuth": {"read"}})',
      );
      expect(files.find(({ path }) => path === 'option/oauth.go')?.content).toContain(
        'requestconfig.SchemeScopes(config, "OAuth", rootScopes)',
      );
    },
  );

  it.each([
    ['auth', ''],
    ['auth', ', enable_v2: true'],
    ['auth-oauth', ''],
    ['auth-oauth', ', enable_v2: true'],
  ])(
    'refuses nothing of %s under per-endpoint security (target options %j)',
    async (fixtureName, surfaceOptions) => {
      const fixture = join(fixturesDirectory, fixtureName);
      const configDirectory = mkdtempSync(join(root, 'inspect-'));
      writeFileSync(
        join(configDirectory, 'openapi.yml'),
        readFileSync(join(fixture, 'openapi.yml')),
      );
      writeFileSync(
        join(configDirectory, 'stainless.yml'),
        readFileSync(join(fixture, 'stainless.yml'), 'utf8')
          .replace(/\r\n/g, '\n')
          .replace(/targets:[\s\S]*$/, goTargetBlock(surfaceOptions, true)),
      );
      const model = await buildFixtureModel(configDirectory, ['go']);

      expect(model.client.isPerEndpointSecurity).toBe(true);
      expect(goWriter.inspect(model).shapes).toEqual([]);
    },
  );

  it(
    'replaces Bearer with the scheme keyword on v1 (auth-legacy)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      await writeAndTest('auth-legacy', goTargetBlock('', false), [
        'auth_helper_test.go',
        'auth_legacy_test.go',
      ]);
    },
  );

  it(
    'fetches, shares, refreshes and replaces an OAuth2 client-credentials token (auth-oauth)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const files = await writeAndTest(
        'auth-oauth',
        goTargetBlock(', enable_v2: true', false),
        ['auth_helper_test.go', 'auth_oauth_helper_test.go', 'auth_oauth_test.go'],
        (config) =>
          config
            .replace(
              'client_id: { type: string,',
              'client_id: { type: string, read_env: AUTHCO_CLIENT_ID,',
            )
            .replace(
              'client_secret:\n      { type: string,',
              'client_secret:\n      { type: string, read_env: AUTHCO_CLIENT_SECRET,',
            ),
      );
      const requestConfig = files.find(
        ({ path }) => path === 'internal/requestconfig/requestconfig.go',
      );

      expect(files.find(({ path }) => path === 'option/oauth.go')?.content).toMatchSnapshot(
        'option/oauth.go',
      );
      expect(
        files.find(({ path }) => path === 'internal/requestconfig/idempotency.go')?.content,
      ).toMatchSnapshot('internal/requestconfig/idempotency.go');
      expect(requestConfig?.content).toContain('setIdempotencyKey(req)');
      expect(files.some(({ path }) => path === 'option/idempotency.go')).toBe(false);
    },
  );

  it(
    "keeps one idempotency key for a call and its retries, and never replaces the caller's (client-core)",
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildClientCoreModel(repositoryRoot, GoSurface.v2);
      const files = await goWriter.write(model, context);
      const directory = mkdtempSync(join(root, 'client-core-'));
      writeTree(directory, files);
      writeFileSync(
        join(directory, 'idempotency_test.go'),
        readFileSync(join(goTestsDirectory, 'idempotency_test.go'), 'utf8'),
      );

      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await runGoOffline(directory, ['vet', './...']);
      await runGoOffline(directory, ['test', '-count=1', '.']);
    },
  );

  it.each([
    ['', 'Basic dXNlcjpwYXNz', 'Basic dXNlcjo='],
    [', x-stainless-auth: { scheme_keyword: Token }', 'Token dXNlcjpwYXNz', 'Token dXNlcjo='],
    [
      ', x-stainless-auth: { scheme_keyword: Token, disable_base64: true }',
      'Token user:pass',
      'Token user:',
    ],
  ])(
    'sends basic credentials once both are set, whatever the order (scheme auth block %j)',
    { timeout: goColdBuildTimeoutMs },
    async (authBlock, expected, expectedEmptyPassword) => {
      requireGoModuleCache(repositoryRoot);
      const directory = mkdtempSync(join(root, 'basic-'));
      writeFileSync(join(directory, 'openapi.yml'), basicSpec.replace('__AUTH__', authBlock));
      writeFileSync(join(directory, 'stainless.yml'), basicConfig);
      const model: ISdkModel = await buildFixtureModel(directory, ['go']);
      expect(goWriter.inspect(model).shapes).toEqual([]);
      const sdkDirectory = join(directory, 'sdk');
      writeTree(sdkDirectory, await goWriter.write(model, context));
      writeFileSync(
        join(sdkDirectory, 'basic_test.go'),
        readFileSync(join(goTestsDirectory, 'basic_test.go'), 'utf8'),
      );

      expect(listUnformattedGoFiles(toolchain, sdkDirectory)).toEqual([]);
      await runGoOffline(sdkDirectory, ['vet', './...']);
      await runGoOffline(sdkDirectory, ['test', '-count=1', '.'], {
        EXPECTED_AUTHORIZATION: expected,
        EXPECTED_EMPTY_PASSWORD_AUTHORIZATION: expectedEmptyPassword,
      });
    },
  );
});
