import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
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
 * A spec whose operation declares the headers the client sends itself, as anthropic's spec declares
 * `anthropic-version` (a `client_settings.default_headers` key) and `x-api-key` (its API key
 * scheme's header) on every operation, beside one header field of its own (task 639, B4).
 */
const filesSpec = `openapi: 3.0.3
info: { title: Files API, version: 1.0.0 }
paths:
  /files:
    get:
      operationId: listFiles
      parameters:
        - { name: x-feature, in: header, schema: { type: array, items: { $ref: '#/components/schemas/Feature' } } }
        - { name: file-version, in: header, required: true, schema: { type: string } }
        - { name: x-api-key, in: header, required: true, schema: { type: string } }
      responses:
        '200':
          description: The file.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/StoredFile' }
components:
  schemas:
    Feature:
      anyOf:
        - { type: string }
        - { type: string, enum: [alpha, beta], x-stainless-nominal: false }
    StoredFile:
      type: object
      required: [id]
      properties:
        id: { type: string }
  securitySchemes:
    ApiKeyAuth: { type: apiKey, in: header, name: X-Api-Key }
security:
  - ApiKeyAuth: []
`;

/** The files config on v2: the API key and a default header are the client's. */
const filesConfig = `organization: { name: fileco }
client_settings:
  opts:
    api_key: { type: string, auth: { security_scheme: ApiKeyAuth } }
  default_headers: { file-version: '2023-06-01' }
environments:
  production: https://api.files.invalid
resources:
  files:
    models: { feature: Feature, stored_file: StoredFile }
    methods:
      retrieve: get /files
targets:
  go: { package_name: fileco, options: { go_module_path_override: example.invalid/fileco-go, enable_v2: true } }
`;

/** The SDK's Go test: the params hold only the header field of the method's own; the key is the client's. */
const filesGoTest = `package fileco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/fileco-go"
	"example.invalid/fileco-go/option"
)

func TestClientHeaders(t *testing.T) {
	var request string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		request = r.Header.Get("x-feature") + " " + r.Header.Get("X-Api-Key")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"f"}\`))
	}))
	defer server.Close()
	client := fileco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithAPIKey("key"), option.WithMaxRetries(0))
	file, err := client.Files.Get(context.Background(), fileco.FileGetParams{XFeature: []fileco.Feature{fileco.FeatureAlpha}})
	if err != nil || file.ID != "f" || request != "alpha key" {
		t.Fatalf("file %#v %v %q", file, err, request)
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

describe('client-managed headers on the v2 Go surface (M7 task 639, B4, GA1)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-client-headers-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it(
    'GA1: leaves a header the client sends (a default header, the API key header) out of the params struct, as A does, and the SDK vets and runs',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      writeFileSync(join(root, 'openapi.yml'), filesSpec);
      writeFileSync(join(root, 'stainless.yml'), filesConfig);
      const model = await buildFixtureModel(root, ['go']);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const files = await goWriter.write(model, context);
      const source = files.find(({ path }) => path === 'file.go')?.content ?? '';
      expect(source).toContain(
        'type FileGetParams struct {\n\tXFeature []Feature `header:"x-feature,omitzero" json:"-"`\n\tparamObj\n}',
      );
      const directory = join(root, 'sdk');
      writeTree(directory, files);
      writeFileSync(join(directory, 'client_headers_test.go'), filesGoTest);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it('GA1: warns that the default header it leaves out of the params struct is not sent yet', async () => {
    writeFileSync(join(root, 'openapi.yml'), filesSpec);
    writeFileSync(join(root, 'stainless.yml'), filesConfig);
    const model = await buildFixtureModel(root, ['go']);

    expect(goWriter.inspect(model).warnings.map(({ description }) => description)).toContain(
      'client: default header file-version is not written yet',
    );
  });
});
