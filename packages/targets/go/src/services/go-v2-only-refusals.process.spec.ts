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
 * The Petstore v3 shapes v2 refused and v1 wrote (design 2 §8.10, test/fixtures/openapi/petstore-v3):
 * an `int32` property and body field (`Order.quantity`), an optional `date-time` body field
 * (`shipDate`), and a query list (`GET /pet/findByTags`'s `tags`).
 */
const petstoreSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pet/findByTags:
    get:
      operationId: findPetsByTags
      parameters:
        - name: tags
          in: query
          required: false
          schema: { type: array, items: { type: string } }
      responses:
        '200':
          description: The pets.
          content:
            application/json:
              schema: { type: array, items: { $ref: '#/components/schemas/Pet' } }
  /store/order:
    post:
      operationId: placeOrder
      requestBody:
        content:
          application/json:
            schema: { $ref: '#/components/schemas/Order' }
      responses:
        '200':
          description: The order.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Order' }
components:
  schemas:
    Pet:
      type: object
      required: [name]
      properties:
        id: { type: integer, format: int64 }
        name: { type: string }
    Order:
      type: object
      properties:
        id: { type: integer, format: int64 }
        quantity: { type: integer, format: int32 }
        shipDate: { type: string, format: date-time }
`;

/**
 * The config, on one surface.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toPetstoreConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n',
    '  pets:\n    models: { pet: Pet }\n    methods:\n      find_by_tags: get /pet/findByTags\n',
    '  orders:\n    models: { order: Order }\n    methods:\n      create: post /store/order\n',
    toShapeGoTarget(surface),
  ].join('');
}

/** Each surface's order and tags arguments. */
const callArguments: Readonly<Record<GoSurface, readonly [string, string]>> = {
  [GoSurface.v1]: [
    'petstore.OrderNewParams{Quantity: petstore.F(int64(2)), ShipDate: petstore.F(ship)}',
    'petstore.PetFindByTagsParams{Tags: petstore.F([]string{"a", "b"})}',
  ],
  [GoSurface.v2]: [
    'petstore.OrderNewParams{Order: petstore.OrderParam{Quantity: petstore.Int(2), ShipDate: petstore.Time(ship)}}',
    'petstore.PetFindByTagsParams{Tags: []string{"a", "b"}}',
  ],
};

/**
 * The SDK's own test: the order's integer and time are sent and read back, and the tags list is
 * sent comma-separated, the default array format.
 *
 * @param surface - the surface written.
 * @returns the Go test.
 */
function toPetstoreTest(surface: GoSurface): string {
  const [order, tags] = callArguments[surface];
  return `package petstore_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestV2OnlyShapes(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Method+" "+r.URL.RequestURI()+" "+string(body))
		w.Header().Set("Content-Type", "application/json")
		if r.Method == http.MethodGet {
			_, _ = w.Write([]byte(\`[{"id":1,"name":"rex"}]\`))
			return
		}
		_, _ = w.Write([]byte(\`{"id":5,"quantity":2,"shipDate":"2026-12-23T10:00:00Z"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	ship := time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC)
	order, err := client.Orders.New(ctx, ${order})
	if err != nil || order.Quantity != 2 || !order.ShipDate.Equal(ship) {
		t.Fatalf("order %#v %v", order, err)
	}
	pets, err := client.Pets.FindByTags(ctx, ${tags})
	if err != nil || len(*pets) != 1 {
		t.Fatalf("pets %#v %v", pets, err)
	}
	want := []string{
		\`POST /store/order {"quantity":2,"shipDate":"2026-12-23T10:00:00Z"}\`,
		"GET /pet/findByTags?tags=a%2Cb ",
	}
	for i := range want {
		if i >= len(seen) || seen[i] != want[i] {
			t.Fatalf("requests %q", seen)
		}
	}
}
`;
}

describe.each([GoSurface.v1, GoSurface.v2])(
  'the Petstore v3 shapes v2 refused, on %s (M18 task 1338, design 2 §8.10, U-11)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(petstoreSpec, toPetstoreConfig(surface));
      files = await writeShapeSdk(goWriter, model);
    });

    it('writes int32 as int64, a date-time body field and a query list, as snapshotted', () => {
      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(files.find(({ path }) => path === 'order.go')?.content).toMatchSnapshot(
        `order.go ${surface}`,
      );
      expect(files.find(({ path }) => path === 'pet.go')?.content).toMatchSnapshot(
        `pet.go ${surface}`,
      );
    });

    it(
      'the SDK is gofmt-clean, vets, and sends each value as the wire reads it',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(
          checkShapeSdk(files, 'v2_only_test.go', toPetstoreTest(surface)),
        ).resolves.toEqual([]);
      },
    );
  },
);
