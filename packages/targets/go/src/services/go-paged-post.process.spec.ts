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
 * Honcho's paged message list: a POST whose page parameters sit in the query beside a JSON body
 * (honcho-d0fe5dad-openapi.json, `messages/list`), paged by Honcho's `page_number` scheme. MG pages
 * a POST the same way (MG:v1contractproduct.go:86-101, 801-828@92cc7230, v2; v1 UNCONFIRMED).
 */
const listSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /sessions/{session_id}/messages/list:
    post:
      operationId: listMessages
      parameters:
        - { name: session_id, in: path, required: true, schema: { type: string } }
        - { name: page, in: query, required: false, schema: { type: integer } }
        - { name: size, in: query, required: false, schema: { type: integer } }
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
          description: A page of messages.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/MessagePage' }
  /sessions/{session_id}/peers/list:
    post:
      operationId: listPeers
      parameters:
        - { name: session_id, in: path, required: true, schema: { type: string } }
        - { name: page, in: query, required: false, schema: { type: integer } }
      responses:
        '200':
          description: A page of peers.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/MessagePage' }
components:
  schemas:
    Message:
      type: object
      required: [id]
      properties:
        id: { type: string }
    MessagePage:
      type: object
      required: [items, page, pages, total, size]
      properties:
        items: { type: array, items: { $ref: '#/components/schemas/Message' } }
        page: { type: integer }
        pages: { type: integer }
        total: { type: integer }
        size: { type: integer }
`;

/** Honcho's `page_number` scheme (test/fixtures/openapi/honcho/stainless.yml), with typed items. */
const pageScheme = `pagination:
  - name: page
    type: page_number
    request:
      page: { type: integer, x-stainless-pagination-property: { purpose: page_number_param } }
      size: { type: integer }
    response:
      total: { type: integer }
      items: { type: array, x-stainless-pagination-property: { purpose: items } }
      page: { type: integer, x-stainless-pagination-property: { purpose: current_page_number_field } }
      size: { type: integer }
      pages: { type: integer, x-stainless-pagination-property: { purpose: total_page_count_field } }
`;

/**
 * The config, on one surface.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toListConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    pageScheme,
    'resources:\n  messages:\n    models: { message: Message }\n    methods:\n',
    '      list: post /sessions/{session_id}/messages/list\n',
    '      list_peers: post /sessions/{session_id}/peers/list\n',
    toShapeGoTarget(surface),
  ].join('');
}

/** Each surface's params literal for the list: v1's `F` fields, v2's plain and `param.Opt` fields. */
const listParams: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: 'petstore.MessageListParams{Query: petstore.F("hi"), Size: petstore.F(int64(2))}',
  [GoSurface.v2]: 'petstore.MessageListParams{Query: "hi", Size: petstore.Int(2)}',
};

/**
 * The SDK's own tests: the auto-pager walks three pages of the POST, and every request re-sends the
 * JSON body with that page's number in the query; and it stops on an empty page that says more
 * pages remain.
 *
 * @param surface - the surface written.
 * @returns the Go test.
 */
function toListTest(surface: GoSurface): string {
  return `package petstore_test

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestPagedPostResendsTheBody(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Method+" "+r.URL.RequestURI()+" "+string(body))
		page := r.URL.Query().Get("page")
		if page == "" {
			page = "1"
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = fmt.Fprintf(w, \`{"items":[{"id":"m%s"}],"page":%s,"pages":3,"total":3,"size":1}\`, page, page)
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	iter := client.Messages.ListAutoPaging(context.Background(), "s1", ${listParams[surface]})
	ids := []string{}
	for iter.Next() {
		ids = append(ids, iter.Current().ID)
	}
	if err := iter.Err(); err != nil {
		t.Fatalf("paging %v", err)
	}
	if fmt.Sprint(ids) != "[m1 m2 m3]" {
		t.Fatalf("items %q", ids)
	}
	want := []string{
		"POST /sessions/s1/messages/list?size=2 {\\"query\\":\\"hi\\"}",
		"POST /sessions/s1/messages/list?page=2&size=2 {\\"query\\":\\"hi\\"}",
		"POST /sessions/s1/messages/list?page=3&size=2 {\\"query\\":\\"hi\\"}",
	}
	if fmt.Sprint(seen) != fmt.Sprint(want) {
		t.Fatalf("requests %q", seen)
	}
}

func TestPagedPostStopsOnAnEmptyPage(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Query().Get("page") {
		case "":
			_, _ = w.Write([]byte(\`{"items":[{"id":"m1"}],"page":1,"pages":5,"total":5,"size":1}\`))
		case "2":
			_, _ = w.Write([]byte(\`{"items":[],"page":2,"pages":5,"total":5,"size":1}\`))
		default:
			w.WriteHeader(http.StatusTeapot)
		}
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	iter := client.Messages.ListAutoPaging(context.Background(), "s1", ${listParams[surface]})
	ids := []string{}
	for iter.Next() {
		ids = append(ids, iter.Current().ID)
	}
	if err := iter.Err(); err != nil {
		t.Fatalf("paging %v", err)
	}
	if fmt.Sprint(ids) != "[m1]" || requests != 2 {
		t.Fatalf("items %q after %d requests", ids, requests)
	}
}
`;
}

describe.each([GoSurface.v1, GoSurface.v2])(
  'a paged POST with its page in the query beside a JSON body on %s (M18 task 1379)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(listSpec, toListConfig(surface));
      files = await writeShapeSdk(goWriter, model);
    });

    it('writes the POST and its auto-pager, and a POST with no body, as snapshotted', () => {
      const source = files.find(({ path }) => path === 'message.go')?.content ?? '';

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(source).toContain(
        'cfg, err := requestconfig.NewRequestConfig(ctx, http.MethodPost, path, params, &res, opts...)',
      );
      expect(source).toContain('res.SetPageConfig(cfg, raw)');
      expect(source).toMatchSnapshot(`message.go ${surface}`);
    });

    it(
      'the SDK is gofmt-clean, vets, re-sends the body with each of three pages, and stops on an empty page',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(
          checkShapeSdk(files, 'paged_post_test.go', toListTest(surface)),
        ).resolves.toEqual([]);
      },
    );
  },
);

/** The JSON request body of `messages.list` in `listSpec`. */
const jsonListBody = `          application/json:
            schema:
              type: object
              required: [query]
              properties:
                query: { type: string }
`;

/** A paged POST whose body is not JSON: the media type and schema that replace the JSON body. */
interface IRefusedBodyCase {
  /** The encoding, for the test name. */
  readonly encoding: string;
  /** The `content` entry that replaces the JSON body. */
  readonly content: string;
}

/** Every non-JSON body the SDK model reads (`RequestEncoding`): multipart, form, binary and text. */
const refusedBodyCases: readonly IRefusedBodyCase[] = [
  {
    encoding: 'multipart',
    content: jsonListBody.replace('application/json', 'multipart/form-data'),
  },
  {
    encoding: 'form',
    content: jsonListBody.replace('application/json', 'application/x-www-form-urlencoded'),
  },
  {
    encoding: 'binary',
    content: `          application/octet-stream:
            schema: { type: string, format: binary }
`,
  },
  {
    encoding: 'text',
    content: `          text/plain:
            schema: { type: string }
`,
  },
];

describe('a paged POST whose body is not JSON (M18 task 1379)', () => {
  it.each(
    refusedBodyCases.flatMap((bodyCase) =>
      [GoSurface.v1, GoSurface.v2].map((surface) => ({ ...bodyCase, surface })),
    ),
  )(
    'stays refused by pageVerb with a $encoding body on $surface: no pin pages one',
    async ({ content, surface }) => {
      const goWriter = createShapeWriter();
      const model = await buildShapeModel(
        listSpec.replace(jsonListBody, content),
        toListConfig(surface),
      );

      expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toContainEqual(
        expect.stringContaining('a verb other than GET, or a POST whose body is not JSON'),
      );
    },
  );
});
