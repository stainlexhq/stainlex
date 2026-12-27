import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const goTestsDirectory = fileURLToPath(new URL('../../test/go-tests/', import.meta.url));
const toolchain = new ToolchainService(new EnvService());

/** A paged list whose only security is OAuth2 client credentials. */
const itemsSpec = `openapi: 3.0.3
info: { title: Items API, version: 1.0.0 }
paths:
  /items:
    get:
      operationId: listItems
      parameters:
        - { name: page_token, in: query, schema: { type: string } }
      responses:
        '200':
          description: A page.
          content:
            application/json:
              schema:
                type: object
                required: [data, has_more]
                properties:
                  data: { type: array, items: { $ref: '#/components/schemas/Item' } }
                  has_more: { type: boolean }
                  next_page: { type: string, nullable: true }
components:
  schemas:
    Item: { type: object, required: [id], properties: { id: { type: string } } }
  securitySchemes:
    OAuth:
      type: oauth2
      flows:
        clientCredentials:
          tokenUrl: https://auth.items.invalid/oauth/token
          scopes: { read: Read items. }
security:
  - OAuth: [read]
`;

/** The config: the client credentials, a token-page scheme, and per-endpoint security on. */
const itemsConfig = `edition: 2026-01-30
organization: { name: itemco }
environments:
  production: https://api.items.invalid
client_settings:
  opts:
    client_id: { type: string, nullable: true, auth: { security_scheme: OAuth, role: client_id } }
    client_secret: { type: string, nullable: true, auth: { security_scheme: OAuth, role: client_secret } }
pagination:
  - name: token_page
    type: cursor
    request:
      page_token: { type: string, nullable: true, x-stainless-pagination-property: { purpose: next_cursor_param } }
    response:
      data: { type: array, x-stainless-pagination-property: { purpose: items } }
      has_more: { type: boolean, x-stainless-pagination-property: { purpose: has_next_page } }
      next_page: { type: string, nullable: true, x-stainless-pagination-property: { purpose: next_cursor_field } }
resources:
  items:
    models: { item: Item }
    methods:
      list: { endpoint: get /items, paginated: token_page }
targets:
  go: { package_name: itemco, options: { go_module_path_override: example.invalid/itemco-go, enable_v2: true } }
`;

describe('a failed token request on a later page (M5c task 458-P, review N1)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-oauth-paging-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'ends the call with the token error, unwrapped, and is not retried by the page request',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      writeFileSync(join(root, 'openapi.yml'), itemsSpec);
      writeFileSync(join(root, 'stainless.yml'), itemsConfig);
      const model = await buildFixtureModel(root, ['go']);
      expect(goWriter.inspect(model).shapes).toEqual([]);
      const files = await goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      });
      const directory = join(root, 'sdk');
      for (const file of files) {
        mkdirSync(dirname(join(directory, file.path)), { recursive: true });
        writeFileSync(join(directory, file.path), file.content);
      }
      writeFileSync(
        join(directory, 'oauth_paging_test.go'),
        readFileSync(join(goTestsDirectory, 'oauth_paging_test.go'), 'utf8'),
      );

      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await runGoOffline(directory, ['vet', './...']);
      const output = await runGoOffline(directory, ['test', '-count=1', '-v', '.']);
      expect(output).toContain('--- PASS: TestTokenFailureOnALaterPageIsNotRetried');
      expect(
        files.find(({ path }) => path === 'internal/requestconfig/requestconfig.go')?.content,
      ).toContain('if errors.As(err, &final) {');
    },
  );
});
