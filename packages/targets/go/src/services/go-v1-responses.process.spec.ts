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
 * A spec with OneBusAway's `$shared` envelope (onebusaway-c42d3d0a-openapi.yml:1385-1401): `GET
 * /report.json` answers with the shared `ResponseWrapper` itself, as O's report-problem methods do
 * (O:reportproblemwithstop.go:40@f279718).
 */
const sharedSpec = `openapi: 3.0.3
info: { title: Transit API, version: 1.0.0 }
paths:
  /report.json:
    get:
      operationId: report
      responses:
        '200':
          description: The envelope.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/ResponseWrapper' }
components:
  schemas:
    ResponseWrapper:
      type: object
      required: [code, text]
      properties:
        code: { type: integer }
        text: { type: string }
`;

/** The config on v1, with the envelope a `$shared` model. */
const sharedConfig = `organization: { name: transitco }
environments:
  production: https://api.transit.invalid
resources:
  report:
    methods:
      retrieve: get /report.json
  $shared:
    models:
      response_wrapper: ResponseWrapper
targets:
  go: { package_name: transitco, options: { go_module_path_override: example.invalid/transitco-go } }
`;

/** The SDK's Go test: the method decodes the shared envelope, reached through the root alias too. */
const sharedGoTest = `package transitco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/transitco-go"
	"example.invalid/transitco-go/option"
)

func TestSharedEnvelope(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"code":200,"text":"OK"}\`))
	}))
	defer server.Close()
	client := transitco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	var res *transitco.ResponseWrapper
	res, err := client.Report.Get(context.Background())
	if err != nil || res.Code != 200 || res.Text != "OK" || res.JSON.Code.Raw() != "200" {
		t.Fatalf("report %#v %v", res, err)
	}
}
`;

/**
 * OneBusAway's `$shared` `References` in small (onebusaway-c42d3d0a-openapi.yml:1402-1436): lists of
 * schemas no model declares, whose items hold a list of inline objects, an inline object, a nullable
 * one, a list of strings, and an inline enum (L's
 * `DocumentRequiredDocumentUploadsStatus`, L:shared/shared.go:175, 244@008aeaf).
 */
const inlineSpec = `openapi: 3.0.3
info: { title: Transit API, version: 1.0.0 }
paths:
  /references.json:
    get:
      operationId: references
      responses:
        '200':
          description: The references.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Reference' }
components:
  schemas:
    Reference:
      type: object
      required: [situations]
      properties:
        situations:
          type: array
          items: { $ref: '#/components/schemas/Situation' }
        nearbyStops:
          type: array
          items:
            type: object
            properties:
              stopId: { type: string }
    Situation:
      type: object
      required: [id]
      properties:
        id: { type: string }
        routeCodes: { type: array, items: { type: string } }
        activeWindows:
          type: array
          items:
            type: object
            properties:
              from: { type: integer }
        description:
          type: object
          description: The situation's description.
          properties:
            value: { type: string }
        lastKnownLocation:
          type: object
          nullable: true
          properties:
            lat: { type: number }
        severity: { type: string, enum: [low, high] }
`;

/** The config on v1, with `Reference` the `$shared` model `references`, as O's config names it. */
const inlineConfig = `organization: { name: transitco }
environments:
  production: https://api.transit.invalid
resources:
  feed:
    methods:
      retrieve: get /references.json
  $shared:
    models:
      references: Reference
targets:
  go: { package_name: transitco, options: { go_module_path_override: example.invalid/transitco-go } }
`;

/** The SDK's Go test: nested lists and objects decode, through the root aliases too. */
const inlineGoTest = `package transitco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/transitco-go"
	"example.invalid/transitco-go/option"
)

func TestInlineObjects(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"situations":[{"id":"s1","routeCodes":["r1"],"activeWindows":[{"from":7}],"description":{"value":"closed"},"lastKnownLocation":null,"severity":"high"}],"nearbyStops":[{"stopId":"p1"}]}\`))
	}))
	defer server.Close()
	client := transitco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	res, err := client.Feed.Get(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	var situation transitco.ReferencesSituation = res.Situations[0]
	var window transitco.ReferencesSituationsActiveWindow = situation.ActiveWindows[0]
	if situation.ID != "s1" || situation.RouteCodes[0] != "r1" || window.From != 7 || situation.Description.Value != "closed" {
		t.Fatalf("situation %#v", situation)
	}
	if !situation.JSON.LastKnownLocation.IsNull() || situation.Severity != transitco.ReferencesSituationsSeverityHigh {
		t.Fatalf("situation %#v", situation)
	}
	if res.NearbyStops[0].StopID != "p1" || res.NearbyStops[0].JSON.RawJSON() != \`{"stopId":"p1"}\` {
		t.Fatalf("stops %#v", res.NearbyStops)
	}
}
`;

/**
 * OneBusAway's `allOf` envelope (onebusaway-c42d3d0a-openapi.yml:33-55): `GET /agency/{agencyID}.json`
 * answers with the `$shared` `ResponseWrapper` composed with an inline object whose `data` holds a
 * schema no model declares and the `$shared` `References`.
 */
const envelopeSpec = `openapi: 3.0.3
info: { title: Transit API, version: 1.0.0 }
paths:
  /agency/{agencyID}.json:
    get:
      operationId: agency
      parameters:
        - { name: agencyID, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The agency.
          content:
            application/json:
              schema:
                allOf:
                  - $ref: '#/components/schemas/ResponseWrapper'
                  - type: object
                    properties:
                      data: { $ref: '#/components/schemas/AgencyResponse' }
                    required: [data]
components:
  schemas:
    ResponseWrapper:
      type: object
      required: [code, text]
      properties:
        code: { type: integer }
        text: { type: string }
    AgencyResponse:
      type: object
      required: [entry, references]
      properties:
        entry: { $ref: '#/components/schemas/Agency' }
        references: { $ref: '#/components/schemas/Reference' }
    Agency:
      type: object
      required: [id]
      properties:
        id: { type: string }
        fareUrl: { type: string }
    Reference:
      type: object
      required: [agencies]
      properties:
        agencies:
          type: array
          items: { $ref: '#/components/schemas/Agency' }
`;

/** The config on v1, with O's two `$shared` models. */
const envelopeConfig = `organization: { name: transitco }
environments:
  production: https://api.transit.invalid
resources:
  agency:
    methods:
      retrieve: get /agency/{agencyID}.json
  $shared:
    models:
      references: Reference
      response_wrapper: ResponseWrapper
targets:
  go: { package_name: transitco, options: { go_module_path_override: example.invalid/transitco-go } }
`;

/** The SDK's Go test: the envelope's fields are promoted, and the nested data decodes. */
const envelopeGoTest = `package transitco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/transitco-go"
	"example.invalid/transitco-go/option"
)

func TestEnvelope(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"code":200,"text":"OK","data":{"entry":{"id":"a1","fareUrl":"f"},"references":{"agencies":[{"id":"a2"}]}}}\`))
	}))
	defer server.Close()
	client := transitco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	res, err := client.Agency.Get(context.Background(), "a1")
	if err != nil || res.Code != 200 || res.Text != "OK" || res.ResponseWrapper.JSON.Code.Raw() != "200" {
		t.Fatalf("agency %#v %v", res, err)
	}
	var entry transitco.AgencyGetResponseDataEntry = res.Data.Entry
	if entry.ID != "a1" || entry.FareURL != "f" || res.Data.References.Agencies[0].ID != "a2" || res.JSON.Data.Raw() == "" {
		t.Fatalf("agency %#v", res.Data)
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

describe("OneBusAway's v1 responses on the Go v1 surface (M7 task 636 B3-v1, GO2)", () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-v1-responses-'));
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
   * Writes an SDK with a Go test beside it, gofmt-checks it, vets it and runs the test offline.
   *
   * @param model - the SDK model.
   * @param name - the SDK's directory name.
   * @param goTest - the Go test.
   * @returns the written files.
   */
  async function writeAndRun(
    model: ISdkModel,
    name: string,
    goTest: string,
  ): Promise<readonly IOutputFile[]> {
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
    const files = await goWriter.write(model, context);
    const directory = join(root, name);
    writeTree(directory, files);
    writeFileSync(join(directory, 'response_test.go'), goTest);
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf('string');
    return files;
  }

  it(
    'GO2: writes the $shared models in shared/shared.go on v1, aliased in aliases.go, as O places them',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(sharedSpec, sharedConfig);

      const files = await writeAndRun(model, 'shared', sharedGoTest);

      const source = (path: string): string =>
        files.find((file) => file.path === path)?.content ?? '';
      expect(source('shared/shared.go')).toContain(
        'package shared\n\nimport (\n\t"example.invalid/transitco-go/internal/apijson"\n)\n\ntype ResponseWrapper struct {\n',
      );
      expect(source('shared/shared.go')).toContain(
        '// responseWrapperJSON contains the JSON metadata for the struct [ResponseWrapper]\n',
      );
      expect(source('aliases.go')).toContain(
        'type Error = apierror.Error\n\n// This is an alias to an internal type.\ntype ResponseWrapper = shared.ResponseWrapper\n',
      );
      expect(source('report.go')).toContain('(res *shared.ResponseWrapper, err error) {');
    },
  );
  it(
    'GO2: writes v1 inline objects and lists of them, an item named singular and its own types under the plural (O, L)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(inlineSpec, inlineConfig);

      const files = await writeAndRun(model, 'inline', inlineGoTest);

      const shared = files.find((file) => file.path === 'shared/shared.go')?.content ?? '';
      expect(shared).toMatch(
        /\tSituations +\[\]ReferencesSituation +`json:"situations" api:"required"`\n/,
      );
      expect(shared).toMatch(/\tNearbyStops +\[\]ReferencesNearbyStop +`json:"nearbyStops"`\n/);
      expect(shared).toMatch(/\tRouteCodes +\[\]string +`json:"routeCodes"`\n/);
      expect(shared).toMatch(
        /\tActiveWindows +\[\]ReferencesSituationsActiveWindow +`json:"activeWindows"`\n/,
      );
      expect(shared).toMatch(
        /\tLastKnownLocation +ReferencesSituationsLastKnownLocation +`json:"lastKnownLocation" api:"nullable"`\n/,
      );
      expect(shared).toContain(
        "// The situation's description.\ntype ReferencesSituationsDescription struct {\n",
      );
      const order = [
        'type References struct',
        'type ReferencesSituation struct',
        'type ReferencesSituationsActiveWindow struct',
        'type ReferencesSituationsDescription struct',
        'type ReferencesSituationsLastKnownLocation struct',
        'type ReferencesSituationsSeverity string',
        'type ReferencesNearbyStop struct',
      ].map((declaration) => shared.indexOf(declaration));
      expect(order.every((index, at) => index > (order[at - 1] ?? -1))).toBe(true);
      expect(files.find((file) => file.path === 'aliases.go')?.content).toContain(
        '// This is an alias to an internal value.\nconst ReferencesSituationsSeverityHigh = shared.ReferencesSituationsSeverityHigh\n',
      );
    },
  );

  it('GO2: refuses a v1 inline object holding a union, and a list of nullable inline objects', async () => {
    const model = await buildModel(
      inlineSpec
        .replace(
          '            value: { type: string }\n',
          '            value: { type: string }\n            detail: { oneOf: [{ type: string }, { type: integer }] }\n',
        )
        .replace(
          '          items:\n            type: object\n            properties:\n              stopId',
          '          items:\n            type: object\n            nullable: true\n            properties:\n              stopId',
        ),
      inlineConfig,
    );

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'model References: property situations',
      'model References: property nearbyStops',
    ]);
  });
  it(
    'GO2: writes an allOf response as <Service><Method>Response embedding the composed shared model last (O)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(envelopeSpec, envelopeConfig);

      const files = await writeAndRun(model, 'envelope', envelopeGoTest);

      const agency = files.find((file) => file.path === 'agency.go')?.content ?? '';
      expect(agency).toContain(
        'func (r *AgencyService) Get(ctx context.Context, agencyID string, opts ...option.RequestOption) (res *AgencyGetResponse, err error) {',
      );
      expect(agency).toContain(
        'type AgencyGetResponse struct {\n\tData AgencyGetResponseData `json:"data" api:"required"`\n\tJSON agencyGetResponseJSON `json:"-"`\n\tshared.ResponseWrapper\n}\n\n// agencyGetResponseJSON contains the JSON metadata for the struct\n// [AgencyGetResponse]\ntype agencyGetResponseJSON struct {\n\tData        apijson.Field\n\traw         string\n\tExtraFields map[string]apijson.Field\n}\n',
      );
      expect(agency).toMatch(
        /\tReferences shared\.References +`json:"references" api:"required"`\n/,
      );
      expect(agency.indexOf('type AgencyGetResponseData struct')).toBeGreaterThan(
        agency.indexOf('type AgencyGetResponse struct'),
      );
      expect(agency.indexOf('type AgencyGetResponseDataEntry struct')).toBeGreaterThan(
        agency.indexOf('type AgencyGetResponseData struct'),
      );
    },
  );

  it('GO2: refuses a v1 response composing two models, or a model that is not an object struct', async () => {
    const twoModels = envelopeSpec.replace(
      "                  - $ref: '#/components/schemas/ResponseWrapper'\n",
      "                  - $ref: '#/components/schemas/ResponseWrapper'\n                  - $ref: '#/components/schemas/Reference'\n",
    );
    const model = await buildModel(twoModels, envelopeConfig);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method agency.retrieve: its response',
    ]);
  });
});
