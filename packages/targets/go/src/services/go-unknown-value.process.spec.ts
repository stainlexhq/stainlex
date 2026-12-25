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
 * Unknown values in every place M18 task 1421 writes them, from Honcho's shapes
 * (test/fixtures/openapi/honcho/openapi.json): a map of unknown values (`additionalProperties:
 * true`, `Workspace.metadata`), a schema with no type, a list of those, in a response model and a
 * JSON body, and a whole untyped `{}` response (`keys.create`).
 */
const notesSpec = `openapi: 3.0.3
info: { title: Notes, version: 1.0.0 }
paths:
  /notes:
    post:
      operationId: createNote
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [metadata]
              properties:
                metadata: { type: object, additionalProperties: true }
                extra: {}
                values: { type: array, items: {} }
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Note' }
  /notes/{note_id}/raw:
    post:
      operationId: rawNote
      parameters:
        - { name: note_id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: {}
components:
  schemas:
    Note:
      type: object
      required: [id, metadata]
      properties:
        id: { type: string }
        metadata: { type: object, additionalProperties: true }
        extra: {}
        values: { type: array, items: {} }
`;

/** The config on v1; `enable_v2: true` is appended for v2. */
const notesConfig = `organization: { name: notes }
environments:
  production: https://notes.invalid
resources:
  notes:
    models: { note: Note }
    methods:
      create: post /notes
      raw: post /notes/{note_id}/raw
targets:
  go: { package_name: notes, options: { go_module_path_override: example.invalid/notes-go } }
`;

/** The config on v2. */
const notesV2Config = notesConfig.replace('notes-go }', 'notes-go, enable_v2: true }');

/** The JSON the mock server answers both methods with, and the request body it expects. */
const goTestServer = `func newServer(t *testing.T) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/notes/n1/raw" {
			_, _ = w.Write([]byte(\`{"a":{"b":[1,"x"]}}\`))
			return
		}
		body, _ := io.ReadAll(r.Body)
		var sent any
		if err := json.Unmarshal(body, &sent); err != nil || !reflect.DeepEqual(sent, map[string]any{
			"metadata": map[string]any{"a": map[string]any{"b": []any{float64(1), "x"}}},
			"extra":    "e",
			"values":   []any{float64(1), "x"},
		}) {
			t.Errorf("body %s %v", body, err)
		}
		_, _ = w.Write([]byte(\`{"id":"n1","metadata":{"a":{"b":[1,"x"]}},"extra":"e","values":[1,"x"]}\`))
	}))
}

var nested = map[string]any{"a": map[string]any{"b": []any{float64(1), "x"}}}
`;

/** The Go test's imports, the same on both surfaces. */
const goTestImports = `package notes_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"example.invalid/notes-go"
	"example.invalid/notes-go/option"
)

`;

/** The SDK's Go test on v2: `any` values are sent and decoded as JSON's own types. */
const notesV2GoTest = `${goTestImports}${goTestServer}
func TestUnknownValues(t *testing.T) {
	server := newServer(t)
	defer server.Close()
	client := notes.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	note, err := client.Notes.New(context.Background(), notes.NoteNewParams{
		Metadata: map[string]any{"a": map[string]any{"b": []any{1, "x"}}},
		Extra:    "e",
		Values:   []any{1, "x"},
	})
	if err != nil || !reflect.DeepEqual(note.Metadata, nested) || note.Extra != "e" ||
		!reflect.DeepEqual(note.Values, []any{float64(1), "x"}) {
		t.Fatalf("new %#v %v", note, err)
	}
	raw, err := client.Notes.Raw(context.Background(), "n1")
	if err != nil || !reflect.DeepEqual(*raw, any(nested)) {
		t.Fatalf("raw %#v %v", raw, err)
	}
}
`;

/** The SDK's Go test on v1: `interface{}` values, set through the root package's `F`. */
const notesV1GoTest = `${goTestImports}${goTestServer}
func TestUnknownValues(t *testing.T) {
	server := newServer(t)
	defer server.Close()
	client := notes.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	note, err := client.Notes.New(context.Background(), notes.NoteNewParams{
		Metadata: notes.F(map[string]interface{}{"a": map[string]any{"b": []any{1, "x"}}}),
		Extra:    notes.F[interface{}]("e"),
		Values:   notes.F([]interface{}{1, "x"}),
	})
	if err != nil || !reflect.DeepEqual(note.Metadata, nested) || note.Extra != "e" ||
		!reflect.DeepEqual(note.Values, []interface{}{float64(1), "x"}) {
		t.Fatalf("new %#v %v", note, err)
	}
	raw, err := client.Notes.Raw(context.Background(), "n1")
	if err != nil || !reflect.DeepEqual(*raw, interface{}(nested)) {
		t.Fatalf("raw %#v %v", raw, err)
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

describe('unknown values on both Go surfaces (M18 task 1421, ruling R37)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-unknown-value-'));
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
   * @param goTest - the Go test.
   */
  async function writeAndRun(model: ISdkModel, name: string, goTest: string): Promise<void> {
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
    const files = await goWriter.write(model, context);
    const directory = join(root, name);
    writeTree(directory, files);
    writeFileSync(join(directory, 'notes_test.go'), goTest);
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf('string');
  }

  it('writes unknown values as any on v2 (OG, A; the whole response UNCONFIRMED)', async () => {
    const model = await buildModel(notesSpec, notesV2Config);

    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    const notesFile = files.find((file) => file.path === 'note.go')?.content ?? '';
    expect(notesFile).toContain('(res *any, err error) {');
    expect(notesFile).toMatchSnapshot();
  });

  it('writes unknown values as interface{} on v1 (K, L; the whole response UNCONFIRMED)', async () => {
    const model = await buildModel(notesSpec, notesConfig);

    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    const notesFile = files.find((file) => file.path === 'note.go')?.content ?? '';
    expect(notesFile).toContain('(res *interface{}, err error) {');
    expect(notesFile).toMatchSnapshot();
  });

  it('refuses unknown values where no pin shows them: a nullable params field, the query string', async () => {
    const nullableField = notesSpec.replace(
      'extra: {}\n                values',
      'extra: { nullable: true }\n                values',
    );
    const queryMap = notesSpec.replace(
      '      parameters:\n        - { name: note_id',
      '      parameters:\n        - { name: tags, in: query, schema: { type: array, items: {} } }\n        - { name: note_id',
    );

    const v2Nullable = await buildModel(nullableField, notesV2Config);
    const v2Query = await buildModel(queryMap, notesV2Config);
    const v1Query = await buildModel(queryMap, notesConfig);

    expect(goWriter.inspect(v2Nullable).shapes.map(({ description }) => description)).toEqual([
      'method notes.create: body parameter extra',
    ]);
    expect(goWriter.inspect(v2Query).shapes.map(({ description }) => description)).toEqual([
      'method notes.raw: query parameter tags',
    ]);
    expect(goWriter.inspect(v1Query).shapes.map(({ description }) => description)).toEqual([
      'method notes.raw: query parameter tags',
    ]);
  });

  it(
    'sends and decodes v2 unknown values against a mock server, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      await writeAndRun(await buildModel(notesSpec, notesV2Config), 'v2', notesV2GoTest);
    },
  );

  it(
    'sends and decodes v1 unknown values against a mock server, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      await writeAndRun(await buildModel(notesSpec, notesConfig), 'v1', notesV1GoTest);
    },
  );
});
