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
 * Petstore's `GET /store/inventory` (petstore-swagger2/openapi3.yaml:349-365): a map of status codes
 * to `int32` quantities, the shape Stainless writes as `type StoreInventoryResponse
 * map[string]int64` (WG:store.go:45, 52@21c4647e).
 */
const inventorySpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /store/inventory:
    get:
      operationId: getInventory
      description: Returns a map of status codes to quantities
      responses:
        '200':
          description: successful operation
          content:
            application/json:
              schema:
                type: object
                additionalProperties:
                  type: integer
                  format: int32
`;

/** The config on v1; `enable_v2: true` is appended for v2. */
const inventoryConfig = `organization: { name: petstore }
environments:
  production: https://petstore.invalid
resources:
  store:
    methods:
      inventory: get /store/inventory
targets:
  go: { package_name: petstore, options: { go_module_path_override: example.invalid/petstore-go } }
`;

/** The config on v2. */
const inventoryV2Config = inventoryConfig.replace(
  'petstore-go }',
  'petstore-go, enable_v2: true }',
);

/** v2 writes no `int32` (`goFormats`), so its spec's values are plain integers. */
const inventoryV2Spec = inventorySpec.replace('\n                  format: int32', '');

/** The SDK's Go test: the named map decodes from a mock server. */
const inventoryGoTest = `package petstore_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestInventory(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/store/inventory" || r.Method != http.MethodGet {
			t.Errorf("request %s %s", r.Method, r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"available":3,"sold":12}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	var res *petstore.StoreInventoryResponse
	res, err := client.Store.Inventory(context.Background())
	if err != nil || len(*res) != 2 || (*res)["available"] != 3 || (*res)["sold"] != 12 {
		t.Fatalf("inventory %#v %v", res, err)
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

describe("Petstore's map response on both Go surfaces (M18 task 1332, G6, U-8)", () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-map-response-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of a spec and config.
   *
   * @param specYaml - the spec.
   * @param configYaml - the config.
   * @returns the model.
   */
  async function buildModel(specYaml: string, configYaml: string): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), specYaml);
    writeFileSync(join(directory, 'stainless.yml'), configYaml);
    return buildFixtureModel(directory, ['go']);
  }

  /**
   * Writes an SDK with the Go test beside it, gofmt-checks it, vets it and runs the test offline.
   *
   * @param model - the SDK model.
   * @param name - the SDK's directory name.
   * @returns the written files.
   */
  async function writeAndRun(model: ISdkModel, name: string): Promise<readonly IOutputFile[]> {
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
    const files = await goWriter.write(model, context);
    const directory = join(root, name);
    writeTree(directory, files);
    writeFileSync(join(directory, 'inventory_test.go'), inventoryGoTest);
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf('string');
    return files;
  }

  it('writes store.inventory on v1 as the named map StoreInventoryResponse (WG)', async () => {
    const model = await buildModel(inventorySpec, inventoryConfig);

    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    const store = files.find((file) => file.path === 'store.go')?.content ?? '';
    expect(store).toContain(
      'func (r *StoreService) Inventory(ctx context.Context, opts ...option.RequestOption) (res *StoreInventoryResponse, err error) {',
    );
    expect(store).toContain('\ntype StoreInventoryResponse map[string]int64\n');
    expect(store).toMatchSnapshot();
  });

  it('writes store.inventory on v2 as the same named map (UNCONFIRMED on v2)', async () => {
    const model = await buildModel(inventoryV2Spec, inventoryV2Config);

    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    const store = files.find((file) => file.path === 'store.go')?.content ?? '';
    expect(store).toContain('(res *StoreInventoryResponse, err error) {');
    expect(store).toContain('\ntype StoreInventoryResponse map[string]int64\n');
    expect(store).toMatchSnapshot();
  });

  it('refuses a map response whose values no surface writes: objects, nullable values', async () => {
    const objectValues = inventorySpec.replace(
      'type: integer\n                  format: int32',
      'type: object\n                  properties: { count: { type: integer } }',
    );
    const nullableValues = inventorySpec.replace('format: int32', 'nullable: true');

    for (const spec of [objectValues, nullableValues]) {
      for (const config of [inventoryConfig, inventoryV2Config]) {
        const model = await buildModel(spec, config);
        expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
          'method store.inventory: its response',
        ]);
      }
    }
  });

  it(
    'decodes the v1 named map from a mock server, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      await writeAndRun(await buildModel(inventorySpec, inventoryConfig), 'v1');
    },
  );

  it(
    'decodes the v2 named map from a mock server, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      await writeAndRun(await buildModel(inventoryV2Spec, inventoryV2Config), 'v2');
    },
  );
});
