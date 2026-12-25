import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const toolchain = new ToolchainService(new EnvService());
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/**
 * Honcho's nullable response shapes (test/fixtures/openapi/honcho/openapi.json): a nullable `$ref`
 * to a schema no model declares, so a nullable inline object (`SessionSummaries.short_summary`), and
 * a nullable map of such objects (`DeriverStatus.sessions`).
 */
const summariesSpec = `openapi: 3.1.0
info: { title: Summaries, version: 1.0.0 }
paths:
  /summaries:
    get:
      operationId: getSummaries
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/SessionSummaries' }
components:
  schemas:
    SessionSummaries:
      type: object
      required: [id]
      properties:
        id: { type: string }
        short_summary:
          anyOf: [{ $ref: '#/components/schemas/Summary' }, { type: 'null' }]
        long_summary:
          anyOf: [{ $ref: '#/components/schemas/Summary' }, { type: 'null' }]
        sessions:
          anyOf:
            - { type: object, additionalProperties: { $ref: '#/components/schemas/SessionStatus' } }
            - { type: 'null' }
    Summary:
      type: object
      required: [content]
      properties:
        content: { type: string }
    SessionStatus:
      type: object
      required: [pending]
      properties:
        pending: { type: integer }
`;

/** The config on v1; `enable_v2: true` is appended for v2. */
const summariesConfig = `organization: { name: summaries }
environments:
  production: https://summaries.invalid
resources:
  summaries:
    models: { session_summaries: SessionSummaries }
    methods:
      get: get /summaries
targets:
  go: { package_name: summaries, options: { go_module_path_override: example.invalid/summaries-go } }
`;

/** The config on v2. */
const summariesV2Config = summariesConfig.replace(
  'summaries-go }',
  'summaries-go, enable_v2: true }',
);

/** The SDK's Go test: a null object decodes to its zero struct, a set one and the map decode whole. */
const summariesGoTest = `package summaries_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/summaries-go"
	"example.invalid/summaries-go/option"
)

func TestNullableObjects(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"s1","short_summary":null,"long_summary":{"content":"c"},"sessions":{"a":{"pending":2}}}\`))
	}))
	defer server.Close()
	client := summaries.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	res, err := client.Summaries.Get(context.Background())
	if err != nil || res.ShortSummary.Content != "" || res.LongSummary.Content != "c" ||
		len(res.Sessions) != 1 || res.Sessions["a"].Pending != 2 {
		t.Fatalf("get %#v %v", res, err)
	}
}
`;

/**
 * Writes files under a directory.
 *
 * @param directory - the root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('nullable inline objects and maps of them in responses (M18 task 1423, ruling R37)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-nullable-objects-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of the spec and a config.
   *
   * @param configYaml - the config.
   * @returns the model.
   */
  async function buildModel(configYaml: string): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), summariesSpec);
    writeFileSync(join(directory, 'stainless.yml'), configYaml);
    return buildFixtureModel(directory, ['go']);
  }

  it.each([
    ['v2 (OG, H; the map UNCONFIRMED)', summariesV2Config],
    ['v1 (K; the map of inline objects UNCONFIRMED)', summariesConfig],
  ])(
    'writes the nullable object and the nullable map of objects on %s',
    async (_surface, config) => {
      const model = await buildModel(config);

      const files = await goWriter.write(model, context);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(files.find((file) => file.path === 'summary.go')?.content ?? '').toMatchSnapshot();
    },
  );

  it.each([
    ['v2', summariesV2Config],
    ['v1', summariesConfig],
  ])(
    'decodes null and set objects and the map on %s against a mock server, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async (surface, config) => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(config);
      expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
      const directory = join(root, surface);
      writeTree(directory, await goWriter.write(model, context));
      writeFileSync(join(directory, 'summaries_test.go'), summariesGoTest);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );
});
