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

/** The response every method returns. */
const sessionResponse = `      responses:
        '200':
          description: The session.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Session' }
`;

/**
 * Honcho's session peers (honcho-d0fe5dad-openapi.json, `sessions/{session_id}/peers`): a map of a
 * model sent whole by POST, and a list of strings sent whole by DELETE, neither named by a
 * `body_param_name`.
 *
 * @param pathPrefix - the path before `/sessions`, with its own path parameters.
 * @param pathParameters - the path parameters' lines before `session_id`'s.
 * @returns the spec.
 */
function toPeersSpec(pathPrefix: string, pathParameters: string): string {
  const sessionParameter = `${pathParameters}        - { name: session_id, in: path, required: true, schema: { type: string } }\n`;
  return `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  ${pathPrefix}/sessions/{session_id}/peers:
    post:
      operationId: addPeers
      parameters:
${sessionParameter}      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              additionalProperties: { $ref: '#/components/schemas/PeerConfig' }
${sessionResponse}    delete:
      operationId: removePeers
      parameters:
${sessionParameter}      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: array
              items: { type: string }
${sessionResponse}components:
  schemas:
    PeerConfig:
      type: object
      properties:
        observe_me: { type: boolean }
    Session:
      type: object
      properties:
        id: { type: string }
`;
}

/**
 * The config, on one surface.
 *
 * @param surface - the surface written.
 * @param pathPrefix - the path before `/sessions`.
 * @returns the `stainless.yml`.
 */
function toPeersConfig(surface: GoSurface, pathPrefix: string): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  peers:\n    models: { peer_config: PeerConfig, session: Session }\n    methods:\n',
    `      add: post ${pathPrefix}/sessions/{session_id}/peers\n`,
    `      remove: delete ${pathPrefix}/sessions/{session_id}/peers\n`,
    toShapeGoTarget(surface),
  ].join('');
}

/** Each surface's map body literal: v1's `F` fields, v2's `param.Opt` fields. */
const peerMap: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: 'map[string]petstore.PeerConfigParam{"p1": {ObserveMe: petstore.F(true)}}',
  [GoSurface.v2]: 'map[string]petstore.PeerConfigParam{"p1": {ObserveMe: petstore.Bool(true)}}',
};

/**
 * The SDK's own test: each body is sent whole, the map as a JSON object and the list as a JSON
 * array.
 *
 * @param surface - the surface written.
 * @param workspaceField - the path field the params set, or `''`.
 * @param pathPrefix - the requested path before `/sessions`.
 * @returns the Go test.
 */
function toPeersTest(surface: GoSurface, workspaceField: string, pathPrefix: string): string {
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

func TestUnnamedWholeBody(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Method+" "+r.URL.RequestURI()+" "+string(body))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"s1"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	res, err := client.Peers.Add(ctx, "s1", petstore.PeerAddParams{${workspaceField}Body: ${peerMap[surface]}})
	if err != nil || res.ID != "s1" {
		t.Fatalf("add %#v %v", res, err)
	}
	if _, err := client.Peers.Remove(ctx, "s1", petstore.PeerRemoveParams{${workspaceField}Body: []string{"p1", "p2"}}); err != nil {
		t.Fatalf("remove %v", err)
	}
	want := []string{
		"POST ${pathPrefix}/sessions/s1/peers {\\"p1\\":{\\"observe_me\\":true}}",
		"DELETE ${pathPrefix}/sessions/s1/peers [\\"p1\\",\\"p2\\"]",
	}
	if len(seen) != len(want) {
		t.Fatalf("requests %q", seen)
	}
	for i := range want {
		if seen[i] != want[i] {
			t.Fatalf("requests %q", seen)
		}
	}
}
`;
}

describe.each([GoSurface.v1, GoSurface.v2])(
  'a map or a list body sent whole with no body_param_name on %s (M18 task 1425, UNCONFIRMED)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(toPeersSpec('', ''), toPeersConfig(surface, ''));
      files = await writeShapeSdk(goWriter, model);
    });

    it('holds each body in one Body field, marshalled as the body, as snapshotted', () => {
      const source = files.find(({ path }) => path === 'peer.go')?.content ?? '';

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(source).toMatch(/\tBody +map\[string\]PeerConfigParam/);
      expect(source).toMatch(/\tBody +\[\]string/);
      expect(source).toMatchSnapshot(`peer.go ${surface}`);
    });

    it(
      'the SDK is gofmt-clean, vets, and sends the map and the list as the bodies',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(
          checkShapeSdk(files, 'whole_body_test.go', toPeersTest(surface, '', '')),
        ).resolves.toEqual([]);
      },
    );
  },
);

describe("Honcho's form on v2: the body beside a path field (M18 task 1425, UNCONFIRMED)", () => {
  const goWriter = createShapeWriter();
  const pathPrefix = '/workspaces/{workspace_id}';
  const workspaceParameter =
    '        - { name: workspace_id, in: path, required: true, schema: { type: string } }\n';
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildShapeModel(
      toPeersSpec(pathPrefix, workspaceParameter),
      toPeersConfig(GoSurface.v2, pathPrefix),
    );
    files = await writeShapeSdk(goWriter, model);
  });

  it('writes the path field and the Body field in one params struct', () => {
    const source = files.find(({ path }) => path === 'peer.go')?.content ?? '';

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(source).toContain(
      'Add(ctx context.Context, sessionID string, params PeerAddParams, opts ...option.RequestOption) (res *Session, err error) {',
    );
    expect(source).toMatchSnapshot('peer.go v2 beside a path field');
  });

  it(
    'the SDK is gofmt-clean, vets, and sends the bodies with the path filled',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      await expect(
        checkShapeSdk(
          files,
          'whole_body_test.go',
          toPeersTest(GoSurface.v2, 'WorkspaceID: "w1", ', '/workspaces/w1'),
        ),
      ).resolves.toEqual([]);
    },
  );
});

/** A JSON body whose `peers` field is a map of a declared model, not the whole body. */
const peerFieldSpec = toPeersSpec('', '').replace(
  '            schema:\n              type: object\n              additionalProperties:',
  '            schema:\n              type: object\n              properties:\n                peers:\n                  additionalProperties:',
);

/** The SDK's own test: the map field is sent as a JSON object under its own key. */
const peerFieldTest = `package petstore_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestModelMapField(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Method+" "+r.URL.RequestURI()+" "+string(body))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"s1"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	peers := petstore.F(${peerMap[GoSurface.v1]})
	if _, err := client.Peers.Add(context.Background(), "s1", petstore.PeerAddParams{Peers: peers}); err != nil {
		t.Fatalf("add %v", err)
	}
	want := "POST /sessions/s1/peers {\\"peers\\":{\\"p1\\":{\\"observe_me\\":true}}}"
	if len(seen) != 1 || seen[0] != want {
		t.Fatalf("requests %q", seen)
	}
}
`;

describe('a v1 params field that is a map of a declared model (M18 task 1425 review, M4, UNCONFIRMED)', () => {
  const goWriter = createShapeWriter();
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildShapeModel(peerFieldSpec, toPeersConfig(GoSurface.v1, ''));
    files = await writeShapeSdk(goWriter, model);
  });

  it('types it map[string]<Model>Param in a param.Field, as snapshotted', () => {
    const source = files.find(({ path }) => path === 'peer.go')?.content ?? '';

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(source).toMatch(/\tPeers +param\.Field\[map\[string\]PeerConfigParam\]/);
    expect(source).toMatchSnapshot('peer.go v1, a map field');
  });

  it(
    'the SDK is gofmt-clean, vets, and sends the map under its key',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      await expect(checkShapeSdk(files, 'map_field_test.go', peerFieldTest)).resolves.toEqual([]);
    },
  );
});
