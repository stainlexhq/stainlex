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
 * A spec with hypeman's three remaining body shapes (task 639, B5): an enum inside a body object
 * (`network.egress.enforcement.mode`, H instance.go:1626-1648@8dd4897), a map of inline objects
 * (`credentials`, whose value holds a list of inline objects and an inline object, H
 * instance.go:1444, 1485-1555@8dd4897), and a raw `application/gzip` body beside query params
 * (`volumes.create_from_archive`, H volume.go:76-82, 185-222@8dd4897).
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
            schema:
              type: object
              required: [name]
              properties:
                name: { type: string }
                credentials:
                  type: object
                  description: Credential policies keyed by env var name.
                  additionalProperties: { $ref: '#/components/schemas/Credential' }
                network:
                  type: object
                  description: Network configuration for the instance
                  properties:
                    enabled: { type: boolean }
                    egress:
                      type: object
                      properties:
                        enforcement:
                          type: object
                          description: Egress enforcement policy.
                          properties:
                            mode: { type: string, enum: [all, http_https_only], description: The enforcement mode. }
      responses:
        '200':
          description: The instance.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Instance' }
  /volumes/from-archive:
    post:
      operationId: createVolumeFromArchive
      parameters:
        - { name: name, in: query, required: true, schema: { type: string }, description: Volume name }
        - { name: size_gb, in: query, required: true, schema: { type: integer } }
        - { name: id, in: query, required: false, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/gzip:
            schema: { type: string, format: binary }
      responses:
        '201':
          description: The volume.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Volume' }
components:
  schemas:
    Credential:
      type: object
      required: [inject, source]
      properties:
        inject:
          type: array
          items:
            type: object
            required: [as]
            properties:
              as:
                type: object
                required: [header, format]
                properties:
                  format: { type: string }
                  header: { type: string }
              hosts: { type: array, items: { type: string } }
        source:
          type: object
          required: [env]
          properties:
            env: { type: string }
    Instance:
      type: object
      required: [id]
      properties:
        id: { type: string }
    Volume:
      type: object
      required: [id]
      properties:
        id: { type: string }
`;

/** The hosts config on v2. */
const hostsConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  instances:
    models: { instance: Instance }
    methods:
      create: post /instances
  volumes:
    models: { volume: Volume }
    methods:
      create_from_archive: post /volumes/from-archive
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: true } }
`;

/**
 * The SDK's Go test: the map of inline objects and the validated enum marshal; the raw body is sent
 * with its media type beside the query params.
 */
const hostsGoTest = `package hostco_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"example.invalid/hostco-go"
	"example.invalid/hostco-go/option"
)

func TestBodyShapes(t *testing.T) {
	params := hostco.InstanceNewParams{
		Name: "i",
		Credentials: map[string]hostco.InstanceNewParamsCredential{"KEY": {
			Inject: []hostco.InstanceNewParamsCredentialInject{{
				As:    hostco.InstanceNewParamsCredentialInjectAs{Format: "Bearer \${value}", Header: "Authorization"},
				Hosts: []string{"a.invalid"},
			}},
			Source: hostco.InstanceNewParamsCredentialSource{Env: "KEY"},
		}},
		Network: hostco.InstanceNewParamsNetwork{Egress: hostco.InstanceNewParamsNetworkEgress{
			Enforcement: hostco.InstanceNewParamsNetworkEgressEnforcement{Mode: "all"},
		}},
	}
	encoded, err := json.Marshal(params)
	want := \`{"name":"i","credentials":{"KEY":{"inject":[{"as":{"format":"Bearer \${value}","header":"Authorization"},"hosts":["a.invalid"]}],"source":{"env":"KEY"}}},"network":{"egress":{"enforcement":{"mode":"all"}}}}\`
	if err != nil || string(encoded) != want {
		t.Fatalf("params %s %v", encoded, err)
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.URL.Path != "/volumes/from-archive" || r.URL.RawQuery != "name=v&size_gb=2" || r.Header.Get("Content-Type") != "application/gzip" || string(body) != "archive" {
			t.Errorf("request %s %s %s %q", r.URL.Path, r.URL.RawQuery, r.Header.Get("Content-Type"), body)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"vol"}\`))
	}))
	defer server.Close()
	client := hostco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	volume, err := client.Volumes.NewFromArchive(context.Background(), strings.NewReader("archive"), hostco.VolumeNewFromArchiveParams{Name: "v", SizeGB: 2})
	if err != nil || volume.ID != "vol" {
		t.Fatalf("volume %#v %v", volume, err)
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

describe("hypeman's body shapes on the v2 Go surface (M7 task 639, B5, GH1)", () => {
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
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-body-shapes-'));
    writeFileSync(join(root, 'openapi.yml'), hostsSpec);
    writeFileSync(join(root, 'stainless.yml'), hostsConfig);
    model = await buildFixtureModel(root, ['go']);
    files = goWriter.inspect(model).shapes.length === 0 ? await goWriter.write(model, context) : [];
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * A written file's content.
   *
   * @param path - its path.
   * @returns its content, or `''`.
   */
  function readFile(path: string): string {
    return files.find((file) => file.path === path)?.content ?? '';
  }

  it(
    'GH1: writes the three body shapes, and the SDK vets and runs (gofmt, go vet, go test)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const directory = join(root, 'sdk');
      writeTree(directory, files);
      writeFileSync(join(directory, 'body_shapes_test.go'), hostsGoTest);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it('GH1: writes an enum inside a body object as a string with a field validator in init(), as H does', () => {
    const source = readFile('instance.go');

    expect(source).toContain(
      [
        '// Egress enforcement policy.',
        'type InstanceNewParamsNetworkEgressEnforcement struct {',
        '\t// The enforcement mode.',
        '\t//',
        '\t// Any of "all", "http_https_only".',
        '\tMode string `json:"mode,omitzero"`',
        '\tparamObj',
        '}',
        '',
        'func (r InstanceNewParamsNetworkEgressEnforcement) MarshalJSON() (data []byte, err error) {',
        '\ttype shadow InstanceNewParamsNetworkEgressEnforcement',
        '\treturn param.MarshalObject(r, (*shadow)(&r))',
        '}',
        'func (r *InstanceNewParamsNetworkEgressEnforcement) UnmarshalJSON(data []byte) error {',
        '\treturn apijson.UnmarshalRoot(data, r)',
        '}',
        '',
        'func init() {',
        '\tapijson.RegisterFieldValidator[InstanceNewParamsNetworkEgressEnforcement](',
        '\t\t"mode", "all", "http_https_only",',
        '\t)',
        '}',
      ].join('\n'),
    );
    expect(source).not.toContain('type InstanceNewParamsNetworkEgressEnforcementMode');
  });

  it('GH1: writes a map of inline objects as map[string]<Params><Singular>, its list item and object named under the singular, as H does', () => {
    const source = readFile('instance.go');

    for (const line of [
      /\tCredentials map\[string\]InstanceNewParamsCredential `json:"credentials,omitzero"`/,
      /\tInject \[\]InstanceNewParamsCredentialInject +`json:"inject,omitzero" api:"required"`/,
      /\tSource InstanceNewParamsCredentialSource +`json:"source,omitzero" api:"required"`/,
      /\tAs +InstanceNewParamsCredentialInjectAs `json:"as,omitzero" api:"required"`/,
    ]) {
      expect(source).toMatch(line);
    }
    const order = [
      'type InstanceNewParams struct',
      '// The properties Inject, Source are required.\ntype InstanceNewParamsCredential struct',
      '// The property As is required.\ntype InstanceNewParamsCredentialInject struct',
      '// The properties Format, Header are required.\ntype InstanceNewParamsCredentialInjectAs struct',
      '// The property Env is required.\ntype InstanceNewParamsCredentialSource struct',
      '// Network configuration for the instance\ntype InstanceNewParamsNetwork struct',
    ].map((declaration) => source.indexOf(declaration));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((first, second) => first - second)).toEqual(order);
  });

  it('GH1: writes a raw body beside query params as H writes NewFromArchive: params declare MarshalMultipart, then URLQuery', () => {
    const source = readFile('volume.go');

    expect(source).toContain(
      'func (r *VolumeService) NewFromArchive(ctx context.Context, body io.Reader, params VolumeNewFromArchiveParams, opts ...option.RequestOption) (res *Volume, err error) {\n\topts = slices.Concat(r.Options, opts)\n\topts = append([]option.RequestOption{option.WithRequestBody("application/gzip", body)}, opts...)\n\tpath := "volumes/from-archive"\n\terr = requestconfig.ExecuteNewRequest(ctx, http.MethodPost, path, params, &res, opts...)\n\treturn res, err\n}',
    );
    expect(source).toContain(
      [
        'func (r VolumeNewFromArchiveParams) MarshalMultipart() (data []byte, contentType string, err error) {',
        '\tbuf := bytes.NewBuffer(nil)',
      ].join('\n'),
    );
    expect(source).toContain(
      [
        '\treturn buf.Bytes(), writer.FormDataContentType(), nil',
        '}',
        '',
        "// URLQuery serializes [VolumeNewFromArchiveParams]'s query parameters as",
        '// `url.Values`.',
        'func (r VolumeNewFromArchiveParams) URLQuery() (v url.Values, err error) {',
      ].join('\n'),
    );
  });
});
