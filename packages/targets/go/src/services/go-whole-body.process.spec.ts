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
 * A JSON body that is a `$ref` to a model the config declares, as hypeman's
 * `instances.standby` body is `StandbyInstanceRequest` (kernel-hypeman-ebac6953 stainless.yml:85,
 * H:instance.go:1281-1298, 1781-1788@8dd4897), beside a body that is a `$ref` to an undeclared
 * schema, which stays flattened (`CreateInstanceRequest`, H:instance.go `InstanceNewParams`).
 */
const hostsSpec = `openapi: 3.0.3
info: { title: Hosts API, version: 1.0.0 }
paths:
  /instances:
    post:
      operationId: createInstance
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/CreateInstanceRequest' }
      responses:
        '200':
          description: The instance.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Instance' }
  /instances/{id}/standby:
    post:
      operationId: standbyInstance
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/StandbyInstanceRequest' }
      responses:
        '200':
          description: The instance.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Instance' }
components:
  schemas:
    CreateInstanceRequest:
      type: object
      required: [name]
      properties:
        name: { type: string }
    StandbyInstanceRequest:
      type: object
      properties:
        compression_delay: { type: string, description: Delay before compression begins. }
    Instance:
      type: object
      required: [id]
      properties:
        id: { type: string }
`;

/** The hosts config on v2, declaring the standby body as a model. */
const hostsConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  instances:
    models:
      instance: Instance
      standby_instance_request: '#/components/schemas/StandbyInstanceRequest'
    methods:
      create: post /instances
      standby: post /instances/{id}/standby
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: true } }
`;

/** The SDK's Go test: the whole body field is sent as the body itself. */
const hostsGoTest = `package hostco_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/hostco-go"
	"example.invalid/hostco-go/option"
)

func TestWholeBody(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.URL.Path != "/instances/i/standby" || string(body) != \`{"compression_delay":"5m"}\` {
			t.Errorf("request %s %q", r.URL.Path, body)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"i"}\`))
	}))
	defer server.Close()
	client := hostco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	instance, err := client.Instances.Standby(context.Background(), "i", hostco.InstanceStandbyParams{
		StandbyInstanceRequest: hostco.StandbyInstanceRequestParam{CompressionDelay: hostco.String("5m")},
	})
	if err != nil || instance.ID != "i" {
		t.Fatalf("instance %#v %v", instance, err)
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

describe('a JSON body that is a declared model, held whole on the v2 Go surface (M7 task 639, GH1)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-whole-body-'));
    writeFileSync(join(root, 'openapi.yml'), hostsSpec);
    writeFileSync(join(root, 'stainless.yml'), hostsConfig);
    model = await buildFixtureModel(root, ['go']);
    files = goWriter.inspect(model).shapes.length === 0 ? await goWriter.write(model, context) : [];
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * The written `instance.go`.
   *
   * @returns its content, or `''`.
   */
  function readInstanceFile(): string {
    return files.find((file) => file.path === 'instance.go')?.content ?? '';
  }

  it('GH1 InstanceStandbyParams#StandbyInstanceRequest: holds the declared body whole, as H does', () => {
    const source = readInstanceFile();

    expect(source).toContain(
      [
        'type InstanceStandbyParams struct {',
        '\tStandbyInstanceRequest StandbyInstanceRequestParam',
        '\tparamObj',
        '}',
        '',
        'func (r InstanceStandbyParams) MarshalJSON() (data []byte, err error) {',
        '\treturn shimjson.Marshal(r.StandbyInstanceRequest)',
        '}',
        'func (r *InstanceStandbyParams) UnmarshalJSON(data []byte) error {',
        '\treturn apijson.UnmarshalRoot(data, r)',
        '}',
      ].join('\n'),
    );
    expect(source).toContain(
      '\tshimjson "example.invalid/hostco-go/internal/encoding/json"\n\t"example.invalid/hostco-go/internal/requestconfig"',
    );
    expect(source).toContain(
      'func (r *InstanceService) Standby(ctx context.Context, id string, body InstanceStandbyParams, opts ...option.RequestOption) (res *Instance, err error) {',
    );
  });

  it('GH1 StandbyInstanceRequestParam: writes the declared body model in its params form only, and an undeclared body flattened', () => {
    const source = readInstanceFile();

    expect(source).toContain('type StandbyInstanceRequestParam struct {');
    expect(source).not.toContain('type StandbyInstanceRequest struct');
    expect(source).toMatch(
      /type InstanceNewParams struct \{\n\tName string +`json:"name" api:"required"`/,
    );
  });

  it(
    'GH1: the SDK with a whole body vets and sends the body itself (gofmt, go vet, go test)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const directory = join(root, 'sdk');
      writeTree(directory, files);
      writeFileSync(join(directory, 'whole_body_test.go'), hostsGoTest);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );
});
