import type { ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { GoSurface } from '../enums/go-surface.enum.js';
import {
  buildShapeModel,
  checkShapeSdk,
  createShapeWriter,
  toShapeGoTarget,
  writeShapeSdk,
} from '../test-support/go-shape-sdk.spec-support.js';

/**
 * Bodies composed with `allOf` (M8 task 735): two declared models beside own fields; models alone; an
 * `allOf` inside an `allOf`; and one beside a path and a query parameter that share a field's name.
 */
const composedSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pets:
    post:
      operationId: createPet
      requestBody:
        required: true
        content:
          application/json:
            schema:
              allOf:
                - $ref: '#/components/schemas/Base'
                - $ref: '#/components/schemas/Audit'
                - type: object
                  required: [kind]
                  properties:
                    kind: { type: string }
                    nickname: { type: string }
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
  /pets/import:
    post:
      operationId: importPet
      requestBody:
        required: true
        content:
          application/json:
            schema:
              allOf:
                - $ref: '#/components/schemas/Base'
                - $ref: '#/components/schemas/Audit'
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
  /pets/nested:
    post:
      operationId: nestPet
      requestBody:
        required: true
        content:
          application/json:
            schema:
              allOf:
                - allOf:
                    - $ref: '#/components/schemas/Base'
                    - type: object
                      required: [flag]
                      properties: { flag: { type: boolean } }
                - $ref: '#/components/schemas/Audit'
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
  /pets/strict:
    post:
      operationId: strictPet
      requestBody:
        required: true
        content:
          application/json:
            schema:
              allOf:
                - $ref: '#/components/schemas/Base'
                - $ref: '#/components/schemas/Audit'
                - type: object
                  required: [note]
                  properties: { note: { type: string } }
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
  /pets/{name}:
    put:
      operationId: replacePet
      parameters:
        - { name: name, in: path, required: true, schema: { type: string } }
        - { name: note, in: query, required: false, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              allOf:
                - $ref: '#/components/schemas/Base'
                - type: object
                  properties: { nickname: { type: string } }
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
components:
  schemas:
    Base:
      type: object
      required: [name]
      properties:
        name: { type: string }
        note: { type: string }
    Audit:
      type: object
      required: [author]
      properties:
        author: { type: string }
        revision: { type: integer }
    Pet:
      type: object
      properties:
        id: { type: string }
`;

/**
 * The config, on one surface, with a README example that sets own and composed fields.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toComposedConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  pets:\n    models: { base: Base, audit: Audit, pet: Pet }\n    methods:\n',
    '      create: post /pets\n',
    '      import: post /pets/import\n',
    '      nest: post /pets/nested\n',
    '      strict: post /pets/strict\n',
    '      replace: put /pets/{name}\n',
    'readme:\n  example_requests:\n',
    "    default: { endpoint: 'post /pets', params: { kind: dog, name: Rex, author: ann } }\n",
    "    headline: { endpoint: 'post /pets', params: { kind: dog, name: Rex, author: ann } }\n",
    toShapeGoTarget(surface),
  ].join('');
}

/** Each surface's params literals, in call order: every field set, then what is required only. */
const paramsLiterals: Readonly<Record<GoSurface, readonly string[]>> = {
  [GoSurface.v1]: [
    'petstore.PetNewParams{Kind: petstore.F("dog"), Nickname: petstore.F("R"), BaseParam: petstore.BaseParam{Name: petstore.F("Rex"), Note: petstore.F("n")}, AuditParam: petstore.AuditParam{Author: petstore.F("ann"), Revision: petstore.F(int64(2))}}',
    'petstore.PetImportParams{BaseParam: petstore.BaseParam{Name: petstore.F("Rex")}, AuditParam: petstore.AuditParam{Author: petstore.F("ann")}}',
    'petstore.PetNestParams{Flag: petstore.F(true), BaseParam: petstore.BaseParam{Name: petstore.F("Rex")}, AuditParam: petstore.AuditParam{Author: petstore.F("ann")}}',
    'petstore.PetReplaceParams{Note: petstore.F("q"), BaseParam: petstore.BaseParam{Name: petstore.F("Rex"), Note: petstore.F("n")}}',
    'petstore.PetStrictParams{Name: petstore.F("Rex"), Note: petstore.F("n"), AuditParam: petstore.AuditParam{Author: petstore.F("ann")}}',
  ],
  [GoSurface.v2]: [
    'petstore.PetNewParams{Kind: "dog", Nickname: petstore.String("R"), BaseParam: petstore.BaseParam{Name: "Rex", Note: petstore.String("n")}, AuditParam: petstore.AuditParam{Author: "ann", Revision: petstore.Int(2)}}',
    'petstore.PetImportParams{BaseParam: petstore.BaseParam{Name: "Rex"}, AuditParam: petstore.AuditParam{Author: "ann"}}',
    'petstore.PetNestParams{Flag: true, BaseParam: petstore.BaseParam{Name: "Rex"}, AuditParam: petstore.AuditParam{Author: "ann"}}',
    'petstore.PetReplaceParams{Note: petstore.String("q"), BaseParam: petstore.BaseParam{Name: "Rex", Note: petstore.String("n")}}',
    'petstore.PetStrictParams{Name: "Rex", Note: "n", AuditParam: petstore.AuditParam{Author: "ann"}}',
  ],
};

/**
 * The SDK's own test: every composed field reaches the JSON body, an unset optional one is left
 * out, and a query field that shares a composed field's name stays in the query.
 *
 * @param surface - the surface written.
 * @returns the Go test.
 */
function toComposedTest(surface: GoSurface): string {
  const [create, importAll, nest, replace, strict] = paramsLiterals[surface];
  return `package petstore_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestComposedBody(t *testing.T) {
	uri, body := "", map[string]any{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		uri, body = r.Method+" "+r.URL.RequestURI(), map[string]any{}
		if err := json.Unmarshal(raw, &body); err != nil {
			t.Errorf("body %s: %v", raw, err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"p1"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	check := func(err error, wantURI string, want map[string]any) {
		t.Helper()
		if err != nil || uri != wantURI || !reflect.DeepEqual(body, want) {
			t.Errorf("sent %s %v (%v), want %s %v", uri, body, err, wantURI, want)
		}
	}
	_, err := client.Pets.New(ctx, ${create ?? ''})
	check(err, "POST /pets", map[string]any{"kind": "dog", "nickname": "R", "name": "Rex", "note": "n", "author": "ann", "revision": 2.0})
	_, err = client.Pets.Import(ctx, ${importAll ?? ''})
	check(err, "POST /pets/import", map[string]any{"name": "Rex", "author": "ann"})
	_, err = client.Pets.Nest(ctx, ${nest ?? ''})
	check(err, "POST /pets/nested", map[string]any{"flag": true, "name": "Rex", "author": "ann"})
	_, err = client.Pets.Replace(ctx, "p1", ${replace ?? ''})
	check(err, "PUT /pets/p1?note=q", map[string]any{"name": "Rex", "note": "n"})
	_, err = client.Pets.Strict(ctx, ${strict ?? ''})
	check(err, "POST /pets/strict", map[string]any{"name": "Rex", "note": "n", "author": "ann"})
}
`;
}

/** The files each surface writes. */
const filesBySurface = new Map<GoSurface, readonly IOutputFile[]>();
const goWriter = createShapeWriter();

/** The content of one written file, or `''`. */
function readWritten(surface: GoSurface, path: string): string {
  return filesBySurface.get(surface)?.find((file) => file.path === path)?.content ?? '';
}

/** One declaration of a Go file: `type <name> struct { … }`. */
function readStruct(source: string, name: string): string {
  return new RegExp(`^type ${name} struct \\{\\n[\\s\\S]*?^\\}`, 'mu').exec(source)?.[0] ?? '';
}

/** Lists what the writer refuses of the spec, changed. */
async function listRefusals(
  surface: GoSurface,
  change: (spec: string) => string,
): Promise<string[]> {
  const model: ISdkModel = await buildShapeModel(
    change(composedSpec),
    change(toComposedConfig(surface)),
  );
  return goWriter.inspect(model).shapes.map(({ description }) => description);
}

/**
 * Gives the README examples the composed fields their config sets, which the SDK model leaves out
 * as unknown params (`ReadmeExampleService` reads the method's own parameters only).
 */
function withComposedExamples(model: ISdkModel): ISdkModel {
  const params = { kind: 'dog', name: 'Rex', author: 'ann' };
  return {
    ...model,
    readmeExamples: model.readmeExamples.map((example) => ({ ...example, params })),
  };
}

beforeAll(async () => {
  for (const surface of [GoSurface.v1, GoSurface.v2]) {
    const model = withComposedExamples(
      await buildShapeModel(composedSpec, toComposedConfig(surface)),
    );
    filesBySurface.set(surface, await writeShapeSdk(goWriter, model));
  }
});

describe.each([GoSurface.v1, GoSurface.v2])(
  'a body composed with allOf on %s (M8 task 735)',
  (surface) => {
    it('embeds each composed model in the params struct, after its own fields', () => {
      const source = readWritten(surface, 'pet.go');

      expect(readStruct(source, 'PetNewParams')).toMatch(
        /Kind [\s\S]*Nickname [\s\S]*\n\tBaseParam\n\tAuditParam\n/u,
      );
      expect(readStruct(source, 'PetImportParams')).toMatch(/\{\n\tBaseParam\n\tAuditParam\n/u);
      expect(readStruct(source, 'PetNestParams')).toMatch(
        /Flag [\s\S]*\n\tBaseParam\n\tAuditParam\n/u,
      );
      expect(readStruct(source, 'BaseParam')).toMatch(/Name .*json:"name" api:"required"/u);
      expect(readStruct(source, 'BaseParam')).toMatch(/Note .*json:"note/u);
      expect(source).toMatchSnapshot();
    });

    it('sets the composed fields in the endpoint tests and the README example', () => {
      expect(readWritten(surface, 'pet_test.go')).toMatchSnapshot();
      expect(readWritten(surface, 'usage_test.go')).toMatch(
        /BaseParam: petstore\.BaseParam\{\n\t+Name: .*"Rex"/u,
      );
    });

    it(
      'sends every composed field, gofmt- and vet-clean',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        const files = filesBySurface.get(surface) ?? [];

        await expect(
          checkShapeSdk(files, 'composed_test.go', toComposedTest(surface)),
        ).resolves.toEqual([]);
      },
    );

    it('refuses two composed models that declare one field, which Go would drop from the body', async () => {
      const shapes = await listRefusals(surface, (spec) =>
        spec.replace('revision: { type: integer }', 'note: { type: string }'),
      );

      expect(shapes).toContain(
        'method pets.create: a body whose composed models Base and Audit both declare note',
      );
    });

    it('refuses a field two composed models declare when the body declares it only for other targets', async () => {
      const shapes = await listRefusals(surface, (spec) =>
        spec
          .replace('revision: { type: integer }', 'note: { type: string }')
          .replace(
            'nickname: { type: string }',
            "note: { type: string, x-stainless-skip: ['go'] }",
          ),
      );

      expect(shapes).toContain(
        'method pets.create: a body whose composed models Base and Audit both declare note',
      );
    });

    it('writes a field the body redeclares once, required as either says, and embeds no copy of it', () => {
      const struct = readStruct(readWritten(surface, 'pet.go'), 'PetStrictParams');

      expect(struct.match(/^\t(?:Name|Note) /gmu)).toEqual(['\tName ', '\tNote ']);
      expect(struct).toMatch(/Name .*json:"name" api:"required"/u);
      expect(struct).toMatch(/Note .*json:"note" api:"required"/u);
      expect(struct).not.toContain('BaseParam');
      expect(struct).toContain('\n\tAuditParam\n');
    });

    it('refuses a field the body redeclares with another type, naming both', async () => {
      const shapes = await listRefusals(surface, (spec) =>
        spec.replace(
          'properties: { note: { type: string } }',
          'properties: { note: { type: integer } }',
        ),
      );

      expect(shapes).toEqual([
        'method pets.strict: a body that declares note with another type than its composed model Base',
      ]);
    });

    it('embeds a model composed twice once, and lets a path argument take an embedded type name', async () => {
      const shapes = await listRefusals(surface, (spec) =>
        spec
          .replace(
            "- $ref: '#/components/schemas/Audit'",
            "- $ref: '#/components/schemas/Audit'\n                - $ref: '#/components/schemas/Base'",
          )
          .replace('/pets/{name}:', '/pets/{base_param}:')
          .replace('{ name: name, in: path', '{ name: base_param, in: path'),
      );

      expect(shapes).toEqual([]);
    });

    it('refuses a composed body that is not JSON, a composed model Go does not write and a nested declared one', async () => {
      const multipart = await listRefusals(surface, (spec) =>
        spec.replace(
          'application/json:\n            schema:\n              allOf',
          'multipart/form-data:\n            schema:\n              allOf',
        ),
      );
      const skipped = await listRefusals(surface, (spec) =>
        spec.replace('    Audit:\n', "    Audit:\n      x-stainless-skip: ['go']\n"),
      );
      const nested = await listRefusals(surface, (spec) =>
        spec.replace(
          '    Audit:\n      type: object\n',
          "    Audit:\n      allOf: [{ $ref: '#/components/schemas/Pet' }]\n      type: object\n",
        ),
      );

      expect(multipart).toContain(
        'method pets.create: a body composed with allOf that is not sent as JSON',
      );
      expect(skipped).toContain(
        'method pets.create: a body composed of the model Audit, which Go does not write as an object',
      );
      expect(nested).toContainEqual(expect.stringMatching(/^model Audit: /u));
    });
  },
);
