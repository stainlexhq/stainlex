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
 * Models declared in the config that a request sends: `Draft`, which only requests use, and `Rule`,
 * which an answer holds too. Each holds an inline object with an enum, an object below it, a list of
 * objects and an enum of its own. The answer composes `Base` with fields of its own, a `float` among them.
 */
const ordersSpec = `openapi: 3.1.0
info: { title: Orders, version: 1.0.0 }
paths:
  /orders:
    get:
      operationId: listOrders
      parameters:
        - { name: owner, in: query, required: true, schema: { type: string, format: uuid } }
        - { name: after, in: query, schema: { type: string, format: uuid } }
      responses:
        '204': { description: Listed. }
    post:
      operationId: createOrder
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [draft]
              properties:
                draft: { $ref: '#/components/schemas/Draft' }
                rules: { type: array, items: { $ref: '#/components/schemas/Rule' } }
                proof: { type: string, format: byte }
                extra: { type: object }
      responses:
        '200':
          description: The order.
          content:
            application/json:
              schema:
                allOf:
                  - { $ref: '#/components/schemas/Base' }
                  - type: object
                    required: [weight, rule]
                    properties:
                      weight: { type: number, format: float }
                      extra: { type: object }
                      rule: { $ref: '#/components/schemas/Rule' }
components:
  schemas:
    Base:
      type: object
      required: [id]
      properties: { id: { type: string } }
    Draft:
      type: object
      required: [address]
      properties:
        speed: { type: string, enum: [slow, fast] }
        address:
          type: object
          required: [street]
          properties:
            street: { type: string }
            kind: { type: string, enum: [home, work] }
            geo: { type: object, required: [lat], properties: { lat: { type: number } } }
        items:
          type: array
          items: { type: object, required: [sku], properties: { sku: { type: string } } }
    Rule:
      type: object
      properties:
        effect: { type: string, enum: [allow, deny] }
        target: { type: object, required: [path], properties: { path: { type: string } } }
`;

/** The config, on v2, with `Draft` in the resource and `Rule` and `Base` shared. */
const ordersConfig = [
  'organization: { name: petstore }\n',
  'environments: { production: https://orders.invalid }\n',
  'resources:\n  $shared:\n    models: { rule: Rule, base: Base }\n',
  '  orders:\n    models: { draft: Draft }\n    methods:\n',
  '      list: get /orders\n      create: post /orders\n',
  toShapeGoTarget(GoSurface.v2),
].join('');

/** The SDK's own test: what is sent for each shape, and what is read of the composed answer. */
const ordersGoTest = `package petstore_test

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

func TestRequestModelShapes(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.URL.RequestURI()+" "+string(body))
		if r.Method == http.MethodGet {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"o1","weight":0.5,"extra":{"v":1},"rule":{"effect":"deny","target":{"path":"/x"}}}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	order, err := client.Orders.New(ctx, petstore.OrderNewParams{
		Draft: petstore.DraftParam{
			Speed: petstore.DraftSpeedFast,
			Address: petstore.DraftAddressParam{
				Street: "Main",
				Kind:   "home",
				Geo:    petstore.DraftAddressGeoParam{Lat: 1.5},
			},
			Items: []petstore.DraftItemParam{{Sku: "s1"}},
		},
		Rules: []shared.RuleParam{{Effect: shared.RuleEffectAllow, Target: shared.RuleTargetParam{Path: "/y"}}},
		Proof: petstore.String("aGk="),
		Extra: map[string]any{"v": 1},
	})
	if err != nil {
		t.Fatalf("new %v", err)
	}
	if order.ID != "o1" || order.Weight != 0.5 || order.Rule.Effect != shared.RuleEffectDeny || order.Rule.Target.Path != "/x" {
		t.Errorf("order %#v", order)
	}
	if err := client.Orders.List(ctx, petstore.OrderListParams{Owner: "u1", After: petstore.String("u2")}); err != nil {
		t.Fatalf("list %v", err)
	}
	want := []string{
		\`/orders {"draft":{"address":{"street":"Main","geo":{"lat":1.5},"kind":"home"},"items":[{"sku":"s1"}],"speed":"fast"},"proof":"aGk=","extra":{"v":1},"rules":[{"effect":"allow","target":{"path":"/y"}}]}\`,
		"/orders?after=u2&owner=u1 ",
	}
	for i := range want {
		if i >= len(seen) || seen[i] != want[i] {
			t.Errorf("requests %q", seen)
		}
	}
}
`;

describe('models of the config that hold inline types in a request, on v2', () => {
  const goWriter = createShapeWriter();
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildShapeModel(ordersSpec, ordersConfig);
    files = await writeShapeSdk(goWriter, model);
  });

  it('refuses none of them', () => {
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
  });

  it('names an inline object of a params form as A names ToolInputSchemaParam, and an enum as its response does', () => {
    const order = files.find(({ path }) => path === 'order.go')?.content ?? '';
    const shared = files.find(({ path }) => path === 'shared/shared.go')?.content ?? '';

    for (const line of [
      /\tSpeed +DraftSpeed +`json:"speed,omitzero"`/,
      /\ntype DraftSpeed string\n/,
      /\tAddress +DraftAddressParam +`json:"address,omitzero" api:"required"`/,
      /\tGeo +DraftAddressGeoParam +`json:"geo,omitzero"`/,
      /\tKind +string +`json:"kind,omitzero"`/,
      /\tItems +\[\]DraftItemParam +`json:"items,omitzero"`/,
      /\tWeight +float64 +`json:"weight" api:"required"`/,
      /\} `json:"-"`\n\tshared\.Base\n\}/,
      /\tExtra +any +`json:"extra,omitzero"`/,
      /\tExtra +any +`json:"extra"`/,
      /\tOwner +string +`query:"owner" api:"required" format:"uuid" json:"-"`/,
      /\tAfter +param\.Opt\[string\] +`query:"after,omitzero" format:"uuid" json:"-"`/,
      /\tProof +param\.Opt\[string\] +`json:"proof,omitzero" format:"byte"`/,
    ]) {
      expect(order).toMatch(line);
    }
    expect(shared).toMatch(/\tTarget RuleTargetParam +`json:"target,omitzero"`/);
    expect(shared.match(/^type RuleEffect string$/gm)).toHaveLength(1);
  });

  it(
    'sends each shape and reads the composed answer, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      await expect(checkShapeSdk(files, 'orders_test.go', ordersGoTest)).resolves.toEqual([]);
    },
  );
});
