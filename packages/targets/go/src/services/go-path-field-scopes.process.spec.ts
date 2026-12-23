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
 * Honcho's three path-field shapes (honcho-d0fe5dad-openapi.json): a non-positional `workspace_id`
 * beside query fields (`peers.card`), alone on a GET (`messages.retrieve`) and beside a multipart
 * body (`messages.upload`).
 */
const scopesSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /workspaces/{workspace_id}/sessions/{session_id}/card:
    get:
      operationId: getCard
      parameters:
        - { name: workspace_id, in: path, required: true, schema: { type: string } }
        - { name: session_id, in: path, required: true, schema: { type: string } }
        - { name: target, in: query, required: false, schema: { type: string } }
${sessionResponse}  /workspaces/{workspace_id}/sessions/{session_id}:
    get:
      operationId: getSession
      parameters:
        - { name: workspace_id, in: path, required: true, schema: { type: string } }
        - { name: session_id, in: path, required: true, schema: { type: string } }
${sessionResponse}  /workspaces/{workspace_id}/sessions/{session_id}/upload:
    post:
      operationId: uploadFile
      parameters:
        - { name: workspace_id, in: path, required: true, schema: { type: string } }
        - { name: session_id, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [peer_id]
              properties:
                peer_id: { type: string }
${sessionResponse}components:
  schemas:
    Session:
      type: object
      properties:
        id: { type: string }
`;

/** The config, on v2. */
const scopesConfig = [
  'organization: { name: petstore }\n',
  'environments: { production: https://petstore.invalid/api/v3 }\n',
  'resources:\n  sessions:\n    models: { session: Session }\n    methods:\n',
  '      card: get /workspaces/{workspace_id}/sessions/{session_id}/card\n',
  '      retrieve: get /workspaces/{workspace_id}/sessions/{session_id}\n',
  '      upload: post /workspaces/{workspace_id}/sessions/{session_id}/upload\n',
  toShapeGoTarget(GoSurface.v2),
].join('');

/**
 * The SDK's own test: each path field fills the path, the query field goes in the query string, the
 * multipart field in the body, and the path field in neither.
 */
const scopesTest = `package petstore_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestPathFieldScopes(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		hasWorkspace := strings.Contains(string(body), "w1")
		hasPeer := strings.Contains(string(body), "p1")
		line := r.Method + " " + r.URL.RequestURI()
		if hasPeer && !hasWorkspace {
			line += " peer"
		}
		seen = append(seen, line)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"s1"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	if _, err := client.Sessions.Card(ctx, "s1", petstore.SessionCardParams{WorkspaceID: "w1", Target: petstore.String("t1")}); err != nil {
		t.Fatalf("card %v", err)
	}
	if _, err := client.Sessions.Card(ctx, "s1", petstore.SessionCardParams{WorkspaceID: "w1"}); err != nil {
		t.Fatalf("card %v", err)
	}
	res, err := client.Sessions.Get(ctx, "s1", petstore.SessionGetParams{WorkspaceID: "w1"})
	if err != nil || res.ID != "s1" {
		t.Fatalf("get %#v %v", res, err)
	}
	if _, err := client.Sessions.Upload(ctx, "s1", petstore.SessionUploadParams{WorkspaceID: "w1", PeerID: "p1"}); err != nil {
		t.Fatalf("upload %v", err)
	}
	if _, err := client.Sessions.Get(ctx, "s1", petstore.SessionGetParams{}); err == nil {
		t.Fatalf("get without a workspace")
	}
	want := []string{
		"GET /workspaces/w1/sessions/s1/card?target=t1",
		"GET /workspaces/w1/sessions/s1/card",
		"GET /workspaces/w1/sessions/s1",
		"POST /workspaces/w1/sessions/s1/upload peer",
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

describe('v2 path fields beside query fields, alone on a GET and beside a multipart body (M18 task 1424)', () => {
  const goWriter = createShapeWriter();
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildShapeModel(scopesSpec, scopesConfig);
    files = await writeShapeSdk(goWriter, model);
  });

  it('writes each path field in its params struct, as snapshotted', () => {
    const source = files.find(({ path }) => path === 'session.go')?.content ?? '';

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(source).toContain(
      'Card(ctx context.Context, sessionID string, params SessionCardParams, opts ...option.RequestOption) (res *Session, err error) {',
    );
    expect(source).toContain(
      'Get(ctx context.Context, sessionID string, query SessionGetParams, opts ...option.RequestOption) (res *Session, err error) {',
    );
    expect(source).toContain(
      '\terr = requestconfig.ExecuteNewRequest(ctx, http.MethodGet, path, nil, &res, opts...)\n',
    );
    expect(source).toContain(
      'Upload(ctx context.Context, sessionID string, params SessionUploadParams, opts ...option.RequestOption) (res *Session, err error) {',
    );
    expect(source).toMatchSnapshot('session.go v2');
  });

  it(
    'the SDK is gofmt-clean, vets, and sends each path field in the path only',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      await expect(checkShapeSdk(files, 'path_field_test.go', scopesTest)).resolves.toEqual([]);
    },
  );
});
