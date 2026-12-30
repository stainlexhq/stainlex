import { describe, expect, it } from 'vitest';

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
 * A model that holds itself: as a required field (a tree with no end, which only `null` or a missing
 * field ends), as an optional one and as a list's items, sent and answered.
 */
const nodesSpec = `openapi: 3.1.0
info: { title: Nodes, version: 1.0.0 }
paths:
  /nodes:
    post:
      operationId: createNode
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: '#/components/schemas/Node' }
      responses:
        '200':
          description: The node.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Node' }
components:
  schemas:
    Node:
      type: object
      required: [name, next]
      properties:
        name: { type: string }
        next: { $ref: '#/components/schemas/Node' }
        parent: { $ref: '#/components/schemas/Node' }
        children: { type: array, items: { $ref: '#/components/schemas/Node' } }
`;

/** The config, on one surface. */
const toNodesConfig = (surface: GoSurface): string =>
  [
    'organization: { name: petstore }\n',
    'environments: { production: https://nodes.invalid }\n',
    'resources:\n  nodes:\n    models: { node: Node }\n    methods:\n',
    '      create: post /nodes\n',
    toShapeGoTarget(surface),
  ].join('');

/** The params that send a node with the nodes it holds, by surface; v2 holds a whole body in one field. */
const nodeParams: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: `petstore.NodeNewParams{
		Name:     petstore.F("a"),
		Next:     petstore.F(&petstore.NodeParam{Name: petstore.F("b")}),
		Children: petstore.F([]petstore.NodeParam{{Name: petstore.F("c")}}),
	}`,
  [GoSurface.v2]: `petstore.NodeNewParams{Node: petstore.NodeParam{
		Name:     "a",
		Next:     &petstore.NodeParam{Name: "b"},
		Children: []petstore.NodeParam{{Name: "c"}},
	}}`,
};

/** The SDK's own test: a node is sent with the nodes it holds, and read the same way. */
const toNodesTest = (surface: GoSurface): string => `package petstore_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

const node = \`{"name":"a","next":{"name":"b"},"children":[{"name":"c"}]}\`

func TestRecursiveModels(t *testing.T) {
	sent := ""
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		sent = string(body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(node))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	answered, err := client.Nodes.New(context.Background(), ${nodeParams[surface]})
	if err != nil {
		t.Fatalf("new %v", err)
	}
	if sent != node && sent != \`{"children":[{"name":"c"}],"name":"a","next":{"name":"b"}}\` {
		t.Errorf("sent %s", sent)
	}
	if answered.Next == nil || answered.Next.Name != "b" || answered.Next.Next != nil || answered.Parent != nil || answered.Children[0].Name != "c" {
		t.Errorf("answered %#v", answered)
	}
}
`;

describe.each([GoSurface.v1, GoSurface.v2])('a model that holds itself, on %s', (surface) => {
  const goWriter = createShapeWriter();

  it('holds itself behind a pointer, but as it is in a list', async () => {
    const model = await buildShapeModel(nodesSpec, toNodesConfig(surface));
    const files = await writeShapeSdk(goWriter, model);
    const source = files.find(({ path }) => path === 'node.go')?.content ?? '';

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
    expect(source).toMatch(/\tNext +\*Node +`json:"next" api:"required"`/);
    expect(source).toMatch(/\tParent +\*Node +`json:"parent"`/);
    expect(source).toMatch(/\tChildren +\[\]Node +`json:"children"`/);
    expect(source).toMatch(
      surface === GoSurface.v1
        ? /\tNext +param\.Field\[\*NodeParam\] +`json:"next" api:"required"`/
        : /\tNext +\*NodeParam +`json:"next,omitzero" api:"required"`/,
    );
  });

  it(
    'compiles, sends the nodes a node holds and reads them, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const model = await buildShapeModel(nodesSpec, toNodesConfig(surface));
      const files = await writeShapeSdk(goWriter, model);

      await expect(checkShapeSdk(files, 'nodes_test.go', toNodesTest(surface))).resolves.toEqual(
        [],
      );
    },
  );
});

/** The node of `nodesSpec`, which holds itself through an inline object and through a list of them too. */
const inlineNodesSpec = `${nodesSpec}        wrap:
          type: object
          properties: { deep: { $ref: '#/components/schemas/Node' } }
        links:
          type: array
          items: { type: object, properties: { to: { $ref: '#/components/schemas/Node' } } }
`;

/** The SDK's own test: the nodes below the inline objects are sent, each as deep as the caller goes. */
const inlineNodesTest = `package petstore_test

import (
	"encoding/json"
	"testing"

	"example.invalid/petstore-go"
)

func TestInlineRecursion(t *testing.T) {
	sent, err := json.Marshal(petstore.NodeParam{
		Name:  "a",
		Next:  &petstore.NodeParam{Name: "b"},
		Wrap:  petstore.NodeWrapParam{Deep: &petstore.NodeParam{Name: "c"}},
		Links: []petstore.NodeLinkParam{{To: &petstore.NodeParam{Name: "d"}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	want := \`{"name":"a","next":{"name":"b"},"links":[{"to":{"name":"d"}}],"wrap":{"deep":{"name":"c"}}}\`
	if string(sent) != want {
		t.Errorf("sent %s", sent)
	}
}
`;

describe('a model that holds itself through an inline object, on v2', () => {
  it(
    'is written with a pointer below the inline object, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const goWriter = createShapeWriter();
      const model = await buildShapeModel(inlineNodesSpec, toNodesConfig(GoSurface.v2));

      expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
      const files = await writeShapeSdk(goWriter, model);
      await expect(checkShapeSdk(files, 'inline_test.go', inlineNodesTest)).resolves.toEqual([]);
    },
  );
});
