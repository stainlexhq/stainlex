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
 * A query parameter `api_key` beside a body field `api-key`, both `APIKey` in Go, an inline enum
 * `kind` on both sides, and `page` and `name`, which share no name.
 */
const clashSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pets:
    post:
      operationId: createPet
      parameters:
        - { name: api_key, in: query, required: true, schema: { type: string } }
        - { name: kind, in: query, schema: { type: string, enum: [short, long] } }
        - { name: page, in: query, schema: { type: integer } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [api-key]
              properties:
                api-key: { type: string }
                kind: { type: string, enum: [cat, dog] }
                name: { type: string }
      responses:
        '200': { description: ok, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
components:
  schemas:
    Pet: { type: object, properties: { id: { type: string } } }
`;

/**
 * The config, on one surface.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  pets:\n    models: { pet: Pet }\n    methods:\n      create: post /pets\n',
    toShapeGoTarget(surface),
  ].join('');
}

/** Each surface's params literal setting every field. */
const paramsLiterals: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]:
    'petstore.PetNewParams{BodyAPIKey: petstore.F("b"), QueryAPIKey: petstore.F("q"), BodyKind: petstore.F(petstore.PetNewParamsBodyKindCat), QueryKind: petstore.F(petstore.PetNewParamsQueryKindLong), Name: petstore.F("Rex"), Page: petstore.F(int64(2))}',
  [GoSurface.v2]:
    'petstore.PetNewParams{BodyAPIKey: "b", QueryAPIKey: "q", BodyKind: petstore.PetNewParamsBodyKindCat, QueryKind: petstore.PetNewParamsQueryKindLong, Name: petstore.String("Rex"), Page: petstore.Int(2)}',
};

/** The body each surface sends: v2 writes its `param.Opt` fields before the other optional ones. */
const jsonBodies: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: '{\\"api-key\\":\\"b\\",\\"kind\\":\\"cat\\",\\"name\\":\\"Rex\\"}',
  [GoSurface.v2]: '{\\"api-key\\":\\"b\\",\\"name\\":\\"Rex\\",\\"kind\\":\\"cat\\"}',
};

/**
 * The SDK's own test: each field goes to its own place under its wire name.
 *
 * @param surface - the surface written.
 * @returns the Go test.
 */
function toClashTest(surface: GoSurface): string {
  return `package petstore_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestQueryAndBodyNames(t *testing.T) {
	seen := ""
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = r.URL.RequestURI() + " " + string(body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"p1"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	if _, err := client.Pets.New(context.Background(), ${paramsLiterals[surface]}); err != nil {
		t.Fatal(err)
	}
	if want := "/pets?api_key=q&kind=long&page=2 ${jsonBodies[surface]}"; seen != want {
		t.Fatalf("sent %q, want %q", seen, want)
	}
}
`;
}

describe.each([GoSurface.v1, GoSurface.v2])(
  'a query parameter and a body field of one Go name on %s (R-C)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(clashSpec, toConfig(surface));
      files = await writeShapeSdk(goWriter, model);
    });

    it('prefixes each clashing field with its place and leaves every other name', () => {
      const source = files.find(({ path }) => path === 'pet.go')?.content ?? '';
      const struct = /type PetNewParams struct \{\n([\s\S]*?)\n\}/u.exec(source)?.[1] ?? '';
      const names = [...struct.matchAll(/^\t([A-Z]\w*) /gmu)].map(([, name]) => name);

      expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
      expect(names.sort()).toEqual([
        'BodyAPIKey',
        'BodyKind',
        'Name',
        'Page',
        'QueryAPIKey',
        'QueryKind',
      ]);
    });

    it('refuses a clash the rule does not cover, a header beside a body field', async () => {
      const spec = clashSpec.replace('name: api_key, in: query', 'name: Api-Key, in: header');
      const headerModel = await buildShapeModel(spec, toConfig(surface));

      expect(goWriter.inspect(headerModel).shapes.map(({ description }) => description)).toContain(
        'the name APIKey in type PetNewParams, declared by method pets.create and method pets.create',
      );
    });

    it(
      'the SDK is gofmt-clean, vets, and sends each field in its place',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(checkShapeSdk(files, 'names_test.go', toClashTest(surface))).resolves.toEqual(
          [],
        );
      },
    );
  },
);
