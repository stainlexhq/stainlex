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
 * Petstore v3's `Pet` with its `Category` (test/fixtures/openapi/petstore-v3/openapi.json), small:
 * `Category` is sent in the create body and read back in the response, as L's shared `Address` is
 * (L:shared/shared.go:28,69@008aeaf); `Carrier` is only sent, so it has the params form alone, as L's
 * `CarrierParam` (L:shared/shared.go:93@008aeaf).
 */
const petSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pet:
    post:
      operationId: addPet
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [name]
              properties:
                name: { type: string }
                category: { $ref: '#/components/schemas/Category' }
                carrier: { $ref: '#/components/schemas/Carrier' }
      responses:
        '200':
          description: The pet.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
components:
  schemas:
    Carrier:
      type: object
      properties:
        qr_code_url: { type: string }
    Category:
      type: object
      properties:
        id: { type: integer, format: int64 }
        name: { type: string }
    Pet:
      type: object
      required: [name]
      properties:
        name: { type: string }
        category: { $ref: '#/components/schemas/Category' }
`;

/** The config on v1, with `$shared` closed over `Category` as `lint --fix` leaves Petstore v3's (R24, R50). */
const petConfig = [
  'organization: { name: petstore }\n',
  'environments: { production: https://petstore.invalid/api/v3 }\n',
  'resources:\n  $shared:\n    models: { carrier: Carrier, category: Category, pet: Pet }\n',
  '  pets:\n    methods: { create: post /pet }\n',
  toShapeGoTarget(GoSurface.v1),
].join('');

/** The SDK's own test: the shared params form is sent through its root alias, and read back. */
const sharedParamsTest = `package petstore_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
	"example.invalid/petstore-go/shared"
)

func TestSharedParams(t *testing.T) {
	sent := ""
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		sent = string(body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write(body)
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	var category petstore.CategoryParam = shared.CategoryParam{ID: petstore.F(int64(3)), Name: petstore.F("dogs")}
	res, err := client.Pets.New(context.Background(), petstore.PetNewParams{
		Name:     petstore.F("Rex"),
		Category: petstore.F(category),
	})
	if err != nil || sent != \`{"category":{"id":3,"name":"dogs"},"name":"Rex"}\` {
		t.Fatalf("sent %s %v", sent, err)
	}
	var read petstore.Category = res.Category
	if read.Name != "dogs" || read.ID != 3 {
		t.Fatalf("read %#v", res)
	}
}
`;

describe('a $shared object used in requests on v1 (M18 task 1431, R50)', () => {
  const goWriter = createShapeWriter();
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildShapeModel(petSpec, petConfig);
    files = await writeShapeSdk(goWriter, model);
  });

  it('writes its response struct then its <Model>Param form in shared/shared.go, aliased as L does', () => {
    const source = (path: string): string =>
      files.find((file) => file.path === path)?.content ?? '';

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(source('aliases.go')).toContain(
      '// This is an alias to an internal type.\ntype Category = shared.Category\n\n// This is an alias to an internal type.\ntype CategoryParam = shared.CategoryParam\n',
    );
    expect(source('pet.go')).toMatch(
      /\tCategory param\.Field\[shared\.CategoryParam\] +`json:"category"`\n/,
    );
    // A model only sent has its params form alone (L:shared/shared.go:93@008aeaf).
    expect(source('shared/shared.go')).toContain('type CarrierParam struct {\n');
    expect(source('shared/shared.go')).not.toContain('type Carrier struct');
    expect(source('aliases.go')).toContain(
      '// This is an alias to an internal type.\ntype CarrierParam = shared.CarrierParam\n',
    );
    expect(source('shared/shared.go')).toMatchSnapshot('shared/shared.go');
  });

  it(
    'the SDK is gofmt-clean, vets, and sends the shared params form',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      await expect(
        checkShapeSdk(files, 'shared_params_test.go', sharedParamsTest),
      ).resolves.toEqual([]);
    },
  );
});
