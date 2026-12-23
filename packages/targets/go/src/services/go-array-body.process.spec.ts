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
 * The Petstore's `POST /user/createWithList`, whose optional JSON body is a list of `User`, beside
 * a list of strings sent whole (`POST /user/tags`), as the upstream Petstore v3 declares the first
 * (test/fixtures/openapi/petstore-v3/openapi.json).
 */
const arrayBodySpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /user/createWithList:
    post:
      operationId: createUsersWithListInput
      requestBody:
        content:
          application/json:
            schema:
              type: array
              items: { $ref: '#/components/schemas/User' }
      responses:
        '200':
          description: The user.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/User' }
  /user/tags:
    post:
      operationId: tagUsers
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: array
              items: { type: string }
      responses:
        '204': { description: Tagged. }
components:
  schemas:
    User:
      type: object
      properties:
        id: { type: integer, format: int64 }
        username: { type: string }
`;

/**
 * The config, on one surface, naming the list `items` as Stainless's Petstore does
 * (test/fixtures/config/real/stainless-docs-platform-pet-store/stainless.yml:81-83).
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toArrayBodyConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  users:\n    models: { user: User }\n    methods:\n',
    '      create_with_list: { endpoint: post /user/createWithList, body_param_name: items }\n',
    '      tag: { endpoint: post /user/tags, body_param_name: tags }\n',
    toShapeGoTarget(surface),
  ].join('');
}

/** Each surface's `User` element with an ID and a username. */
const userElements: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: '{ID: petstore.F(int64(1)), Username: petstore.F("ann")}',
  [GoSurface.v2]: '{ID: petstore.Int(1), Username: petstore.String("ann")}',
};

/**
 * The SDK's own test: each list is sent as the body itself, not inside an object.
 *
 * @param surface - the surface written.
 * @returns the Go test.
 */
function toArrayBodyTest(surface: GoSurface): string {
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

func TestArrayBody(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.URL.Path+" "+r.Header.Get("Content-Type")+" "+string(body))
		if r.URL.Path == "/user/tags" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":1,"username":"ann"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	user, err := client.Users.NewWithList(ctx, petstore.UserNewWithListParams{
		Items: []petstore.UserParam{${userElements[surface]}},
	})
	if err != nil || user.Username != "ann" {
		t.Fatalf("user %#v %v", user, err)
	}
	if err := client.Users.Tag(ctx, petstore.UserTagParams{Tags: []string{"a", "b"}}); err != nil {
		t.Fatalf("tag %v", err)
	}
	want := []string{
		\`/user/createWithList application/json [{"id":1,"username":"ann"}]\`,
		\`/user/tags application/json ["a","b"]\`,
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
  'a JSON body that is a list, sent whole, on %s (M18 task 1334, design 2 §8.5, U-7)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(arrayBodySpec, toArrayBodyConfig(surface));
      files = await writeShapeSdk(goWriter, model);
    });

    it('holds the list in one field named for the body and marshals it as the body, as snapshotted', () => {
      const source = files.find(({ path }) => path === 'user.go')?.content ?? '';

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(source).toContain(
        'NewWithList(ctx context.Context, body UserNewWithListParams, opts ...option.RequestOption) (res *User, err error) {',
      );
      expect(source).toMatchSnapshot(`user.go ${surface}`);
    });

    it(
      'the SDK is gofmt-clean, vets, and sends each list as the JSON body itself',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(
          checkShapeSdk(files, 'array_body_test.go', toArrayBodyTest(surface)),
        ).resolves.toEqual([]);
      },
    );
  },
);

describe('a list sent whole on v1, in WG form (M18 task 1334)', () => {
  const goWriter = createShapeWriter();

  it('declares Items []UserParam tagged json:"items,required" and MarshalRoot(r.Items) (WG:user.go:177-183)', async () => {
    const model = await buildShapeModel(arrayBodySpec, toArrayBodyConfig(GoSurface.v1));
    const source =
      (await writeShapeSdk(goWriter, model)).find(({ path }) => path === 'user.go')?.content ?? '';

    expect(source).toContain(
      [
        'type UserNewWithListParams struct {',
        '\tItems []UserParam `json:"items,required"`',
        '}',
        '',
        'func (r UserNewWithListParams) MarshalJSON() (data []byte, err error) {',
        '\treturn apijson.MarshalRoot(r.Items)',
        '}',
      ].join('\n'),
    );
  });
});

describe('a list sent whole on v2, by analogy with a model body (M18 task 1334, UNCONFIRMED)', () => {
  const goWriter = createShapeWriter();

  it('holds the list untagged and marshals it through shimjson, as a model body held whole', async () => {
    const model = await buildShapeModel(arrayBodySpec, toArrayBodyConfig(GoSurface.v2));
    const source =
      (await writeShapeSdk(goWriter, model)).find(({ path }) => path === 'user.go')?.content ?? '';

    expect(source).toContain(
      [
        'type UserNewWithListParams struct {',
        '\tItems []UserParam',
        '\tparamObj',
        '}',
        '',
        'func (r UserNewWithListParams) MarshalJSON() (data []byte, err error) {',
        '\treturn shimjson.Marshal(r.Items)',
        '}',
      ].join('\n'),
    );
  });
});
