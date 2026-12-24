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
 * Spotify's `GET /artists/{id}/albums`, small (test/fixtures/openapi/spotify/openapi.yml): an
 * offset page whose item is an `allOf` of a schema and an inline object, which no model declares.
 */
const discographySpec = `openapi: 3.0.3
info: { title: Spotify, version: 1.0.0 }
paths:
  /artists/{id}/albums:
    get:
      operationId: getArtistsAlbums
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
        - { name: offset, in: query, required: false, schema: { type: integer } }
      responses:
        '200':
          description: Pages of albums.
          content:
            application/json:
              schema:
                type: object
                properties:
                  total: { type: integer }
                  items:
                    type: array
                    items: { $ref: '#/components/schemas/ArtistDiscographyAlbumObject' }
components:
  schemas:
    SimplifiedAlbumObject:
      type: object
      required: [id, name]
      properties:
        id: { type: string }
        name: { type: string }
    ArtistDiscographyAlbumObject:
      allOf:
        - $ref: '#/components/schemas/SimplifiedAlbumObject'
        - type: object
          required: [album_group]
          properties:
            album_group: { type: string }
`;

/**
 * The config, on one surface, with Spotify's offset scheme.
 *
 * @param surface - the surface written.
 * @returns the `stainless.yml`.
 */
function toDiscographyConfig(surface: GoSurface): string {
  return [
    'organization: { name: petstore }\n',
    'environments: { production: https://spotify.invalid/v1 }\n',
    'pagination:\n  - name: offset_page\n    type: offset\n    request:\n',
    '      offset: { type: integer, x-stainless-pagination-property: { purpose: offset_count_param } }\n',
    '    response:\n',
    '      items: { type: array, x-stainless-pagination-property: { purpose: items } }\n',
    '      total: { type: integer, x-stainless-pagination-property: { purpose: offset_total_count_field } }\n',
    'resources:\n  artists:\n    subresources:\n      albums:\n        methods:\n',
    '          list:\n            endpoint: get /artists/{id}/albums\n            paginated: offset_page\n',
    toShapeGoTarget(surface),
  ].join('');
}

/** The SDK's own test: the page's items decode into the method's own response struct. */
const discographyTest = `package petstore_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/petstore-go"
	"example.invalid/petstore-go/option"
)

func TestPageItemObject(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"total":1,"items":[{"id":"a1","name":"First","album_group":"album"}]}\`))
	}))
	defer server.Close()
	client := petstore.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	page, err := client.Artists.Albums.List(context.Background(), "x", petstore.ArtistAlbumListParams{})
	if err != nil || len(page.Items) != 1 {
		t.Fatalf("page %#v %v", page, err)
	}
	var item petstore.ArtistAlbumListResponse = page.Items[0]
	if item.ID != "a1" || item.Name != "First" || item.AlbumGroup != "album" {
		t.Fatalf("item %#v", item)
	}
}
`;

describe.each([GoSurface.v1, GoSurface.v2])(
  'a page item from an allOf object no model declares on %s (M18 task 1434, U-50)',
  (surface) => {
    const goWriter = createShapeWriter();
    let model: ISdkModel;
    let files: readonly IOutputFile[];

    beforeAll(async () => {
      model = await buildShapeModel(discographySpec, toDiscographyConfig(surface));
      files = await writeShapeSdk(goWriter, model);
    });

    it('pages the method own <Prefix><Method>Response struct, as snapshotted', () => {
      const source = files.find(({ path }) => path === 'artistalbum.go')?.content ?? '';

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(source).toContain('(res *pagination.OffsetPage[ArtistAlbumListResponse], err error)');
      expect(source).toMatchSnapshot(`artistalbum.go ${surface}`);
    });

    it(
      'the SDK is gofmt-clean, vets, and decodes the items',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(checkShapeSdk(files, 'page_item_test.go', discographyTest)).resolves.toEqual(
          [],
        );
      },
    );
  },
);
