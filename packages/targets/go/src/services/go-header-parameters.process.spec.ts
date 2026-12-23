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
 * The Petstore's `DELETE /pet/{petId}` with its optional `api_key` header alone, and a create
 * method whose JSON body sits beside an optional `Idempotency-Key` header, as L's `CardNewParams`
 * (L:card.go:52-55, 1324@008aeaf).
 */
const headersSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pet:
    post:
      operationId: addPet
      parameters:
        - { name: Idempotency-Key, in: header, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                name: { type: string }
      responses:
        '200':
          description: The pet.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
  /pet/{petId}:
    delete:
      operationId: deletePet
      parameters:
        - { name: api_key, in: header, required: false, schema: { type: string } }
        - { name: petId, in: path, required: true, schema: { type: integer, format: int64 } }
      responses:
        '204': { description: Deleted. }
components:
  schemas:
    Pet:
      type: object
      required: [id]
      properties:
        id: { type: integer, format: int64 }
`;

/**
 * The config, on one surface.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toHeadersConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  pets:\n    models: { pet: Pet }\n    methods:\n',
    '      create: post /pet\n',
    '      delete: delete /pet/{petId}\n',
    toShapeGoTarget(surface),
  ].join('');
}

/** How each surface sets an optional string field: `F` on v1, `String` on v2. */
const optionalString: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: 'petstore.F',
  [GoSurface.v2]: 'petstore.String',
};

/**
 * The SDK's own test: a set header is sent, an unset one is not, and a header field stays out of
 * the JSON body.
 *
 * @param surface - the surface written.
 * @returns the Go test.
 */
function toHeaderTest(surface: GoSurface): string {
  const set = optionalString[surface];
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

func TestHeaderParameters(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Method+" "+r.Header.Get("api_key")+" "+r.Header.Get("Idempotency-Key")+" "+string(body))
		if r.Method == http.MethodDelete {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":1}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	if err := client.Pets.Delete(ctx, 1, petstore.PetDeleteParams{APIKey: ${set}("k1")}); err != nil {
		t.Fatalf("delete %v", err)
	}
	if err := client.Pets.Delete(ctx, 1, petstore.PetDeleteParams{}); err != nil {
		t.Fatalf("delete %v", err)
	}
	if _, err := client.Pets.New(ctx, petstore.PetNewParams{Name: ${set}("rex"), IdempotencyKey: ${set}("i1")}); err != nil {
		t.Fatalf("new %v", err)
	}
	want := []string{"DELETE k1  ", "DELETE   ", \`POST  i1 {"name":"rex"}\`}
	for i := range want {
		if i >= len(seen) || seen[i] != want[i] {
			t.Fatalf("requests %q", seen)
		}
	}
}
`;
}

describe.each([GoSurface.v1, GoSurface.v2])(
  'header parameters on %s (M18 task 1331, design 2 §8.3, U-10)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(headersSpec, toHeadersConfig(surface));
      files = await writeShapeSdk(goWriter, model);
    });

    it('writes a header beside a body as L does, and a header alone on a DELETE, as snapshotted', () => {
      const source = files.find(({ path }) => path === 'pet.go')?.content ?? '';

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(source).toContain(
        'New(ctx context.Context, params PetNewParams, opts ...option.RequestOption) (res *Pet, err error) {',
      );
      expect(source).toContain(
        'Delete(ctx context.Context, petID int64, body PetDeleteParams, opts ...option.RequestOption) (err error) {',
      );
      expect(source).toMatchSnapshot(`pet.go ${surface}`);
    });

    it(
      'the SDK is gofmt-clean, vets, and sends a set header, not an unset one, and never in the body',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(
          checkShapeSdk(files, 'header_test.go', toHeaderTest(surface)),
        ).resolves.toEqual([]);
      },
    );
  },
);

describe('header parameters on v1, in L form (M18 task 1331)', () => {
  const goWriter = createShapeWriter();

  it('declares the header last, tagged header:, and sends it when Present (L:card.go:54-55, 1324)', async () => {
    const model = await buildShapeModel(headersSpec, toHeadersConfig(GoSurface.v1));
    const source =
      (await writeShapeSdk(goWriter, model)).find(({ path }) => path === 'pet.go')?.content ?? '';

    expect(source).toMatch(
      /type PetNewParams struct \{\n\tName +param\.Field\[string\] +`json:"name"`\n\tIdempotencyKey param\.Field\[string\] `header:"Idempotency-Key"`\n\}/,
    );
    expect(source).toContain(
      [
        '\tif params.IdempotencyKey.Present {',
        '\t\topts = append(opts, option.WithHeader("Idempotency-Key", fmt.Sprintf("%v", params.IdempotencyKey)))',
        '\t}',
      ].join('\n'),
    );
    expect(source).toContain('func (r PetNewParams) MarshalJSON() (data []byte, err error) {');
    expect(source).not.toContain('func (r PetDeleteParams) MarshalJSON()');
  });
});

describe('header parameters on v2, by analogy (M18 task 1331, UNCONFIRMED)', () => {
  const goWriter = createShapeWriter();

  it('writes an optional scalar header as param.Opt, sent when Valid', async () => {
    const model = await buildShapeModel(headersSpec, toHeadersConfig(GoSurface.v2));
    const source =
      (await writeShapeSdk(goWriter, model)).find(({ path }) => path === 'pet.go')?.content ?? '';

    expect(source).toMatch(/\tAPIKey param\.Opt\[string\] `header:"api_key,omitzero" json:"-"`/);
    expect(source).toContain(
      [
        '\tif body.APIKey.Valid() {',
        '\t\topts = append(opts, option.WithHeader("api_key", fmt.Sprintf("%v", body.APIKey.Value)))',
        '\t}',
      ].join('\n'),
    );
  });
});

/**
 * A required header, and two headers on one method, neither of which any pin shows (M18 review of
 * task 1331): `PUT /pet/{petId}` with a required `X-Request-Id`, and `GET /pet/{petId}` with two
 * optional headers.
 */
const unpinnedHeadersSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pet/{petId}:
    get:
      operationId: getPet
      parameters:
        - { name: petId, in: path, required: true, schema: { type: integer, format: int64 } }
        - { name: X-Trace-Id, in: header, schema: { type: string } }
        - { name: X-Tenant, in: header, schema: { type: string } }
      responses:
        '200':
          description: The pet.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
    put:
      operationId: touchPet
      parameters:
        - { name: petId, in: path, required: true, schema: { type: integer, format: int64 } }
        - { name: X-Request-Id, in: header, required: true, schema: { type: string } }
      responses:
        '204': { description: Touched. }
components:
  schemas:
    Pet:
      type: object
      required: [id]
      properties:
        id: { type: integer, format: int64 }
`;

/**
 * The config of the unpinned headers, on one surface.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toUnpinnedHeadersConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  pets:\n    models: { pet: Pet }\n    methods:\n',
    '      retrieve: get /pet/{petId}\n',
    '      touch: put /pet/{petId}\n',
    toShapeGoTarget(surface),
  ].join('');
}

describe.each([GoSurface.v1, GoSurface.v2])(
  'header parameters no pin shows on %s (review of M18 task 1331)',
  (surface) => {
    const goWriter = createShapeWriter();

    it('refuses a required header and a second header through the header row, as v2 does', async () => {
      const model = await buildShapeModel(unpinnedHeadersSpec, toUnpinnedHeadersConfig(surface));
      const shapes = goWriter.inspect(model).shapes;

      expect(shapes.map(({ subject }) => subject)).toEqual(['pets.retrieve', 'pets.touch']);
      expect(shapes.map(({ description }) => description)).toEqual([
        surface === GoSurface.v1
          ? 'method pets.retrieve: header parameter X-Tenant'
          : 'method pets.retrieve: header parameter X-Tenant, a second header (no pin shows two)',
        'method pets.touch: header parameter X-Request-Id',
      ]);
      expect(new Set(shapes.map(({ userPhrase }) => (userPhrase ?? '').split(' (')[0]))).toEqual(
        new Set(['header parameters of this kind are not supported']),
      );
    });
  },
);
