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
 * The Petstore's `GET` and `DELETE /pet/{petId}` (an `int64` path parameter), a path holding a
 * string and an integer, both positional (as CG `zero_trust/dlpdatasetupload.go:67, 79@08b721e2`
 * does), a number, which no pin shows, and a boolean, which stays refused.
 */
const petsSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pet/{petId}:
    get:
      operationId: getPetById
      parameters:
        - { name: petId, in: path, required: true, schema: { type: integer, format: int64 } }
      responses:
        '200':
          description: The pet.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
    delete:
      operationId: deletePet
      parameters:
        - { name: petId, in: path, required: true, schema: { type: integer, format: int64 } }
      responses:
        '204': { description: Deleted. }
  /owners/{ownerName}/pets/{petId}:
    get:
      operationId: getOwnerPet
      parameters:
        - { name: ownerName, in: path, required: true, schema: { type: string } }
        - { name: petId, in: path, required: true, schema: { type: integer } }
      responses:
        '200':
          description: The pet.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
  /pet/weight/{kilograms}:
    get:
      operationId: weighPet
      parameters:
        - { name: kilograms, in: path, required: true, schema: { type: number, format: double } }
      responses:
        '200':
          description: The pet.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
  /pet/vaccinated/{vaccinated}:
    get:
      operationId: findVaccinated
      parameters:
        - { name: vaccinated, in: path, required: true, schema: { type: boolean } }
      responses:
        '200':
          description: The pet.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pet' }
components:
  schemas:
    Pet:
      type: object
      required: [id, name]
      properties:
        id: { type: integer, format: int64 }
        name: { type: string }
`;

/**
 * The config, on one surface, with or without the boolean path parameter's method.
 *
 * @param surface - the surface written.
 * @param hasBooleanPath - whether `find_vaccinated` is bound.
 * @returns the `stainless.yml`.
 */
function toPetsConfig(surface: GoSurface, hasBooleanPath: boolean): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  pets:\n    models: { pet: Pet }\n    methods:\n',
    '      retrieve: get /pet/{petId}\n',
    '      delete: delete /pet/{petId}\n',
    '      weigh: get /pet/weight/{kilograms}\n',
    hasBooleanPath ? '      find_vaccinated: get /pet/vaccinated/{vaccinated}\n' : '',
    '  owners:\n    methods:\n',
    '      retrieve_pet:\n',
    '        endpoint: get /owners/{ownerName}/pets/{petId}\n',
    '        positional_params: [ownerName, petId]\n',
    toShapeGoTarget(surface),
  ].join('');
}

/** The SDK's own test: each argument reaches the path as `fmt` prints it. */
const pathTest = `package petstore_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestPathArguments(t *testing.T) {
	paths := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths = append(paths, r.Method+" "+r.URL.Path)
		if r.Method == http.MethodDelete {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":7,"name":"rex"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	if pet, err := client.Pets.Get(ctx, 0); err != nil || pet.ID != 7 {
		t.Fatalf("get %#v %v", pet, err)
	}
	if err := client.Pets.Delete(ctx, 7); err != nil {
		t.Fatalf("delete %v", err)
	}
	if _, err := client.Owners.GetPet(ctx, "ann", 7); err != nil {
		t.Fatalf("owner %v", err)
	}
	if _, err := client.Pets.Weigh(ctx, 2.5); err != nil {
		t.Fatalf("weigh %v", err)
	}
	want := []string{"GET /pet/0", "DELETE /pet/7", "GET /owners/ann/pets/7", "GET /pet/weight/2.5"}
	if len(paths) != len(want) {
		t.Fatalf("paths %v", paths)
	}
	for i := range want {
		if paths[i] != want[i] {
			t.Fatalf("paths %v", paths)
		}
	}
}
`;

describe.each([GoSurface.v1, GoSurface.v2])(
  'integer and number path parameters on %s (M18 task 1330, design 2 §8.2, U-2)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(petsSpec, toPetsConfig(surface, false));
      files = await writeShapeSdk(goWriter, model);
    });

    it('writes an integer path argument as int64, formatted %v with no empty check, as snapshotted', () => {
      const source = files.find(({ path }) => path === 'pet.go')?.content ?? '';

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(source).toContain(
        'Get(ctx context.Context, petID int64, opts ...option.RequestOption) (res *Pet, err error) {',
      );
      expect(source).toContain('\tpath := fmt.Sprintf("pet/%v", petID)\n');
      expect(source).not.toContain('petID == ""');
      expect(source).not.toContain('"errors"');
      expect(source).toMatchSnapshot(`pet.go ${surface}`);
    });

    it('keeps %s, the empty check and errors for a string argument beside an integer one', () => {
      const source = files.find(({ path }) => path === 'owner.go')?.content ?? '';

      expect(source).toContain('\tpath := fmt.Sprintf("owners/%s/pets/%v", ownerName, petID)\n');
      expect(source).toContain('\tif ownerName == "" {\n');
      expect(source).toContain('\t"errors"\n');
    });

    it('refuses a boolean path parameter, which no pin shows', async () => {
      const refused = await buildShapeModel(petsSpec, toPetsConfig(surface, true));

      expect(
        goWriter
          .inspect(refused)
          .shapes.map(({ description, userPhrase }) => [description, userPhrase]),
      ).toEqual([
        [
          'method pets.find_vaccinated: path parameter vaccinated',
          'path parameters of this type are not supported (`vaccinated`)',
        ],
      ]);
    });

    it(
      'the SDK is gofmt-clean, vets, and sends each argument in its path',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(checkShapeSdk(files, 'path_test.go', pathTest)).resolves.toEqual([]);
      },
    );
  },
);
