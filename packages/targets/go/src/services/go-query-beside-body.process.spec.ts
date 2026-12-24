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
 * Honcho's message search shape: a POST with a JSON body and optional query parameters beside it
 * (honcho-d0fe5dad-openapi.json, `messages/list`), and a body with no query parameter beside it.
 */
const searchSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /sessions/{session_id}/messages/search:
    post:
      operationId: searchMessages
      parameters:
        - { name: session_id, in: path, required: true, schema: { type: string } }
        - { name: page, in: query, required: false, schema: { type: integer } }
        - { name: reverse, in: query, required: false, schema: { type: boolean } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [query]
              properties:
                query: { type: string }
      responses:
        '200':
          description: The match.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Message' }
  /sessions/{session_id}/messages:
    post:
      operationId: createMessage
      parameters:
        - { name: session_id, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                content: { type: string }
      responses:
        '200':
          description: The message.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Message' }
components:
  schemas:
    Message:
      type: object
      properties:
        id: { type: string }
`;

/**
 * The config, on one surface.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toSearchConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  messages:\n    models: { message: Message }\n    methods:\n',
    '      search: post /sessions/{session_id}/messages/search\n',
    '      create: post /sessions/{session_id}/messages\n',
    toShapeGoTarget(surface),
  ].join('');
}

/** Each surface's params literal for the search: v1's `F` fields, v2's plain and `param.Opt` fields. */
const searchParams: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]:
    'petstore.MessageSearchParams{Query: petstore.F("hi"), Page: petstore.F(int64(2)), Reverse: petstore.F(true)}',
  [GoSurface.v2]:
    'petstore.MessageSearchParams{Query: "hi", Page: petstore.Int(2), Reverse: petstore.Bool(true)}',
};

/** Each surface's search params with no query field set. */
const bareSearchParams: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: 'petstore.MessageSearchParams{Query: petstore.F("hi")}',
  [GoSurface.v2]: 'petstore.MessageSearchParams{Query: "hi"}',
};

/**
 * The SDK's own test: the body fields go in the JSON body and the query fields in the query
 * string, once set and once not.
 *
 * @param surface - the surface written.
 * @returns the Go test.
 */
function toSearchTest(surface: GoSurface): string {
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

func TestQueryBesideBody(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Method+" "+r.URL.RequestURI()+" "+string(body))
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"m1"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	res, err := client.Messages.Search(ctx, "s1", ${searchParams[surface]})
	if err != nil || res.ID != "m1" {
		t.Fatalf("search %#v %v", res, err)
	}
	if _, err := client.Messages.Search(ctx, "s1", ${bareSearchParams[surface]}); err != nil {
		t.Fatalf("search %v", err)
	}
	want := []string{
		"POST /sessions/s1/messages/search?page=2&reverse=true {\\"query\\":\\"hi\\"}",
		"POST /sessions/s1/messages/search {\\"query\\":\\"hi\\"}",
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
  'query parameters beside a JSON body on %s (M18 task 1420)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(searchSpec, toSearchConfig(surface));
      files = await writeShapeSdk(goWriter, model);
    });

    it('holds both in one params struct with MarshalJSON and URLQuery, as snapshotted', () => {
      const source = files.find(({ path }) => path === 'message.go')?.content ?? '';

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(source).toContain(
        'Search(ctx context.Context, sessionID string, params MessageSearchParams, opts ...option.RequestOption) (res *Message, err error) {',
      );
      expect(source).toContain(
        'func (r MessageSearchParams) MarshalJSON() (data []byte, err error) {',
      );
      expect(source).toContain('func (r MessageSearchParams) URLQuery() (v url.Values');
      expect(source).toMatchSnapshot(`message.go ${surface}`);
    });

    it(
      'the SDK is gofmt-clean, vets, and sends the body fields as JSON and the query fields in the URL',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(
          checkShapeSdk(files, 'query_body_test.go', toSearchTest(surface)),
        ).resolves.toEqual([]);
      },
    );
  },
);

describe('a query parameter beside a multipart body (M18 task 1420)', () => {
  it('stays refused by queryBesideBody on v2: no pin shows one', async () => {
    const goWriter = createShapeWriter();
    const spec = searchSpec.replace(
      '          application/json:\n            schema:\n              type: object\n              required: [query]',
      '          multipart/form-data:\n            schema:\n              type: object\n              required: [query]',
    );
    const model = await buildShapeModel(spec, toSearchConfig(GoSurface.v2));

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method messages.search: query parameter page beside a multipart body (no pin shows one)',
      'method messages.search: query parameter reverse beside a multipart body (no pin shows one)',
    ]);
  });
});
