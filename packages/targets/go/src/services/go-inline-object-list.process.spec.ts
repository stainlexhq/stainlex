import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const toolchain = new ToolchainService(new EnvService());
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/**
 * Spotify's `GET /albums` cut down (test/fixtures/openapi/spotify/openapi.yml:4159-4171): a list of
 * objects no model declares, each holding a list of inline objects and an inline object of its own.
 */
const albumsSpec = `openapi: 3.0.3
info: { title: Spotify, version: 1.0.0 }
paths:
  /albums:
    get:
      operationId: getMultipleAlbums
      responses:
        '200':
          description: A set of albums
          content:
            application/json:
              schema:
                type: object
                required: [albums]
                properties:
                  albums:
                    type: array
                    items:
                      type: object
                      required: [id, name]
                      properties:
                        id: { type: string }
                        name: { type: string }
                        artists:
                          type: array
                          items:
                            type: object
                            properties:
                              name: { type: string }
                        followers:
                          type: object
                          properties:
                            total: { type: integer }
`;

/** The config on v1; `enable_v2: true` is added for v2. */
const albumsConfig = `organization: { name: spotify }
environments:
  production: https://spotify.invalid
resources:
  albums:
    methods:
      list: get /albums
targets:
  go: { package_name: spotify, options: { go_module_path_override: example.invalid/spotify-go } }
`;

/** The config on v2. */
const albumsV2Config = albumsConfig.replace('spotify-go }', 'spotify-go, enable_v2: true }');

/**
 * The SDK's Go test: the list of inline objects, and the item's own list and object, decode from a
 * mock server. `NESTED` stands for the item's nested struct prefix, which differs by surface.
 */
const albumsGoTest = `package spotify_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/spotify-go"
	"example.invalid/spotify-go/option"
)

func TestAlbums(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/albums" || r.Method != http.MethodGet {
			t.Errorf("request %s %s", r.Method, r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"albums":[{"id":"a1","name":"One","artists":[{"name":"X"}],"followers":{"total":7}}]}\`))
	}))
	defer server.Close()
	client := spotify.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	res, err := client.Albums.List(context.Background())
	if err != nil || len(res.Albums) != 1 {
		t.Fatalf("albums %#v %v", res, err)
	}
	var album spotify.AlbumListResponseAlbum = res.Albums[0]
	var artists []spotify.NESTEDArtist = album.Artists
	var followers spotify.NESTEDFollowers = album.Followers
	if album.ID != "a1" || album.Name != "One" || len(artists) != 1 || artists[0].Name != "X" || followers.Total != 7 {
		t.Fatalf("album %#v", album)
	}
}
`;

/**
 * Writes files under a directory.
 *
 * @param directory - the root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('a list of inline objects in a response on both Go surfaces (M18 task 1342)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-inline-object-list-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of a spec and config.
   *
   * @param specYaml - the spec.
   * @param configYaml - the config.
   * @returns the model.
   */
  async function buildModel(specYaml: string, configYaml: string): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), specYaml);
    writeFileSync(join(directory, 'stainless.yml'), configYaml);
    return buildFixtureModel(directory, ['go']);
  }

  /**
   * Writes an SDK with the Go test beside it, gofmt-checks it, vets it and runs the test offline.
   *
   * @param configYaml - the config.
   * @param nestedPrefix - the name the item's own inline types are named under.
   * @param name - the SDK's directory name.
   */
  async function writeAndRun(
    configYaml: string,
    nestedPrefix: string,
    name: string,
  ): Promise<void> {
    const model = await buildModel(albumsSpec, configYaml);
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
    const files = await goWriter.write(model, context);
    const directory = join(root, name);
    writeTree(directory, files);
    writeFileSync(
      join(directory, 'albums_test.go'),
      albumsGoTest.replaceAll('NESTED', nestedPrefix),
    );
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf('string');
  }

  it('writes v2 items as <Owner><Singular>, their own inline types under the singular (UNCONFIRMED)', async () => {
    const model = await buildModel(albumsSpec, albumsV2Config);

    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    const album = files.find((file) => file.path === 'album.go')?.content ?? '';
    expect(album).toContain('\tAlbums []AlbumListResponseAlbum `json:"albums" api:"required"`\n');
    expect(album).toContain('\ntype AlbumListResponseAlbum struct {\n');
    expect(album).toMatch(/\tArtists +\[\]AlbumListResponseAlbumArtist /);
    expect(album).toContain('\ntype AlbumListResponseAlbumArtist struct {\n');
    expect(album).toContain('\ntype AlbumListResponseAlbumFollowers struct {\n');
    expect(album).toMatchSnapshot();
  });

  it('keeps v1 items as <Owner><Singular>, their own inline types under the plural (O)', async () => {
    const model = await buildModel(albumsSpec, albumsConfig);

    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    const album = files.find((file) => file.path === 'album.go')?.content ?? '';
    expect(album).toContain('\ntype AlbumListResponseAlbum struct {\n');
    expect(album).toContain('\ntype AlbumListResponseAlbumsArtist struct {\n');
    expect(album).toMatchSnapshot();
  });

  it('refuses a list of nullable inline objects on v2', async () => {
    const nullableItems = albumsSpec.replace(
      '                    items:\n                      type: object\n                      required: [id, name]',
      '                    items:\n                      type: object\n                      nullable: true\n                      required: [id, name]',
    );
    const model = await buildModel(nullableItems, albumsV2Config);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method albums.list: its response',
    ]);
  });

  it(
    'decodes the v2 list from a mock server, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      await writeAndRun(albumsV2Config, 'AlbumListResponseAlbum', 'v2');
    },
  );

  it(
    'decodes the v1 list from a mock server, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      await writeAndRun(albumsConfig, 'AlbumListResponseAlbums', 'v1');
    },
  );
});
