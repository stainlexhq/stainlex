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
 * The Petstore v3's `POST /pet/{petId}/uploadImage`: an octet-stream body beside an optional query
 * parameter (test/fixtures/openapi/petstore-v3/openapi.json), and a raw body alone.
 */
const uploadSpec = `openapi: 3.0.3
info: { title: Petstore, version: 1.0.0 }
paths:
  /pet/{petId}/uploadImage:
    post:
      operationId: uploadFile
      parameters:
        - { name: petId, in: path, required: true, schema: { type: integer, format: int64 } }
        - { name: additionalMetadata, in: query, required: false, schema: { type: string } }
      requestBody:
        content:
          application/octet-stream:
            schema: { type: string, format: binary }
      responses:
        '200':
          description: The upload's outcome.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/ApiResponse' }
  /pet/{petId}/note:
    put:
      operationId: putNote
      parameters:
        - { name: petId, in: path, required: true, schema: { type: integer, format: int64 } }
      requestBody:
        required: true
        content:
          text/plain:
            schema: { type: string }
      responses:
        '204': { description: Stored. }
components:
  schemas:
    ApiResponse:
      type: object
      properties:
        code: { type: integer, format: int64 }
        message: { type: string }
`;

/**
 * The config, on one surface.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toUploadConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://petstore.invalid/api/v3 }\n',
    'resources:\n  pets:\n    models: { api_response: ApiResponse }\n    methods:\n',
    '      upload_image: post /pet/{petId}/uploadImage\n',
    '      put_note: put /pet/{petId}/note\n',
    toShapeGoTarget(surface),
  ].join('');
}

/** How each surface sets an optional string field: `F` on v1, `String` on v2. */
const optionalString: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: 'petstore.F',
  [GoSurface.v2]: 'petstore.String',
};

/**
 * The SDK's own test: the bytes are the body, with the spec's media type, and the query parameter
 * is in the query string, once set and once not.
 *
 * @param surface - the surface written.
 * @returns the Go test.
 */
function toUploadTest(surface: GoSurface): string {
  return `package petstore_test

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestRawBodyWithQuery(t *testing.T) {
	seen := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Method+" "+r.URL.RequestURI()+" "+r.Header.Get("Content-Type")+" "+string(body))
		if r.Method == http.MethodPut {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"code":200,"message":"ok"}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	res, err := client.Pets.UploadImage(ctx, 7, bytes.NewReader([]byte("PNG")), petstore.PetUploadImageParams{
		AdditionalMetadata: ${optionalString[surface]}("m1"),
	})
	if err != nil || res.Message != "ok" {
		t.Fatalf("upload %#v %v", res, err)
	}
	if _, err := client.Pets.UploadImage(ctx, 7, bytes.NewReader([]byte("GIF")), petstore.PetUploadImageParams{}); err != nil {
		t.Fatalf("upload %v", err)
	}
	if err := client.Pets.PutNote(ctx, 7, strings.NewReader("hi")); err != nil {
		t.Fatalf("note %v", err)
	}
	want := []string{
		"POST /pet/7/uploadImage?additionalMetadata=m1 application/octet-stream PNG",
		"POST /pet/7/uploadImage application/octet-stream GIF",
		"PUT /pet/7/note text/plain hi",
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
  'a raw body beside a query parameter on %s (M18 task 1335, design 2 §8.4, U-9)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(uploadSpec, toUploadConfig(surface));
      files = await writeShapeSdk(goWriter, model);
    });

    it('takes the body as a positional io.Reader before params, as snapshotted', () => {
      const source = files.find(({ path }) => path === 'pet.go')?.content ?? '';

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(source).toContain(
        'UploadImage(ctx context.Context, petID int64, body io.Reader, params PetUploadImageParams, opts ...option.RequestOption) (res *APIResponse, err error) {',
      );
      expect(source).toContain(
        '\topts = append([]option.RequestOption{option.WithRequestBody("application/octet-stream", body)}, opts...)',
      );
      expect(source).toMatchSnapshot(`pet.go ${surface}`);
    });

    it(
      'the SDK is gofmt-clean, vets, and sends the bytes as the body and the query in the URL',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(
          checkShapeSdk(files, 'raw_body_test.go', toUploadTest(surface)),
        ).resolves.toEqual([]);
      },
    );
  },
);

describe('a raw body beside a query parameter on v1, ported from v2 (M18 task 1335, UNCONFIRMED)', () => {
  const goWriter = createShapeWriter();

  it("declares the query struct's MarshalMultipart before its URLQuery, as CG's params beside a raw body", async () => {
    const model = await buildShapeModel(uploadSpec, toUploadConfig(GoSurface.v1));
    const source =
      (await writeShapeSdk(goWriter, model)).find(({ path }) => path === 'pet.go')?.content ?? '';

    expect(source).toMatch(
      /type PetUploadImageParams struct \{\n\tAdditionalMetadata param\.Field\[string\] `query:"additionalMetadata"`\n\}\n\nfunc \(r PetUploadImageParams\) MarshalMultipart\(\) \(data \[\]byte, contentType string, err error\) \{\n/,
    );
    expect(source).toContain('func (r PetUploadImageParams) URLQuery() (v url.Values) {');
  });
});
