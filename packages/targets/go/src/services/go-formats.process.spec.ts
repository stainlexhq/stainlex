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
 * A spec with every format the three Go parity fixtures use (task 636): integer `int64` and `int32`,
 * number `double` and `float`, string `date-time`, `date` and `byte`, as response fields, a JSON
 * body and query parameters.
 */
const formatsSpec = `openapi: 3.0.3
info: { title: Disks API, version: 1.0.0 }
paths:
  /disks:
    post:
      operationId: createDisk
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [reclaim_bytes, data]
              properties:
                reclaim_bytes: { type: integer, format: int64 }
                cpus: { type: integer, format: int64 }
                data: { type: string, format: byte }
      responses:
        '200':
          description: The disk.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Disk' }
    get:
      operationId: listDisks
      parameters:
        - { name: lat, in: query, required: true, schema: { type: number, format: double } }
        - { name: lon, in: query, schema: { type: number, format: float } }
        - { name: time, in: query, schema: { type: integer, format: int64 } }
        - { name: day, in: query, schema: { type: string, format: date } }
        - { name: since, in: query, schema: { type: string, format: date-time } }
      responses:
        '200':
          description: The disk.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Disk' }
components:
  schemas:
    Disk:
      type: object
      required: [size_bytes, created_at, data, headway, day]
      properties:
        size_bytes: { type: integer, format: int64 }
        used_bytes: { type: integer, format: int64, nullable: true }
        headway: { type: integer, format: int32 }
        ratio: { type: number, format: double }
        created_at: { type: string, format: date-time }
        ended_at: { type: string, format: date-time, nullable: true }
        day: { type: string, format: date }
        data: { type: string, format: byte }
`;

/**
 * The formats config, on v1 or v2, with the methods given.
 *
 * @param methods - the resource's method lines.
 * @param isV2 - whether `enable_v2` is set.
 * @returns the config.
 */
const buildFormatsConfig = (
  methods: string,
  isV2: boolean,
): string => `organization: { name: diskco }
environments:
  production: https://api.disks.invalid
resources:
  disks:
    models: { disk: Disk }
    methods:
${methods}targets:
  go: { package_name: diskco, options: { go_module_path_override: example.invalid/diskco-go${isV2 ? ', enable_v2: true' : ''} } }
`;

/** The v2 SDK's Go test: a formatted response decodes and a formatted body encodes. */
const v2GoTest = `package diskco_test

import (
	"encoding/json"
	"testing"
	"time"

	"example.invalid/diskco-go"
)

func TestFormats(t *testing.T) {
	var disk diskco.Disk
	data := \`{"size_bytes":9007199254740993,"used_bytes":null,"headway":7,"ratio":0.5,"created_at":"2026-01-02T03:04:05Z","ended_at":null,"data":"aGk="}\`
	if err := json.Unmarshal([]byte(data), &disk); err != nil {
		t.Fatal(err)
	}
	if disk.SizeBytes != 9007199254740993 || disk.Ratio != 0.5 || !disk.CreatedAt.Equal(time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)) || disk.Data != "aGk=" {
		t.Fatalf("disk %#v", disk)
	}
	encoded, err := json.Marshal(diskco.DiskNewParams{ReclaimBytes: 5, Data: "aGk=", CPUs: diskco.Int(2)})
	if err != nil || string(encoded) != \`{"data":"aGk=","reclaim_bytes":5,"cpus":2}\` {
		t.Fatalf("params %s %v", encoded, err)
	}
	query, err := diskco.DiskListParams{Lat: 1.5, Time: diskco.Int(9)}.URLQuery()
	if err != nil || query.Encode() != "lat=1.5&time=9" {
		t.Fatalf("query %s %v", query.Encode(), err)
	}
}
`;

/** The v1 SDK's Go test: a formatted response decodes and formatted query fields serialise. */
const v1GoTest = `package diskco_test

import (
	"encoding/json"
	"testing"
	"time"

	"example.invalid/diskco-go"
)

func TestFormats(t *testing.T) {
	var disk diskco.Disk
	data := \`{"size_bytes":5,"headway":7,"created_at":"2026-01-02T03:04:05Z","day":"2026-01-02"}\`
	if err := json.Unmarshal([]byte(data), &disk); err != nil {
		t.Fatal(err)
	}
	if disk.Headway != 7 || disk.Day.Day() != 2 || disk.CreatedAt.Hour() != 3 {
		t.Fatalf("disk %#v", disk)
	}
	day := time.Date(2026, 1, 2, 0, 0, 0, 0, time.UTC)
	query := diskco.DiskListParams{Lat: diskco.F(1.5), Lon: diskco.F(2.25), Time: diskco.F(int64(9)), Day: diskco.F(day), Since: diskco.F(day)}
	if encoded := query.URLQuery().Encode(); encoded != "day=2026-01-02&lat=1.5&lon=2.25&since=2026-01-02T00%3A00%3A00Z&time=9" {
		t.Fatalf("query %s", encoded)
	}
	body, err := json.Marshal(diskco.DiskNewParams{ReclaimBytes: diskco.F(int64(5)), Born: diskco.F(day)})
	if err != nil || string(body) != \`{"born":"2026-01-02","reclaim_bytes":5}\` {
		t.Fatalf("body %s %v", body, err)
	}
}
`;

/**
 * A spec with the maps the Go parity fixtures use (task 636): a `$ref` to an unconfigured schema
 * with only `additionalProperties` (H's `Tags`), a map of `int64` values, a nullable map, and maps
 * in a JSON body and the query string; and the map shapes no pin shows.
 */
const mapsSpec = `openapi: 3.0.3
info: { title: Pools API, version: 1.0.0 }
paths:
  /pools:
    post:
      operationId: createPool
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                tags: { $ref: '#/components/schemas/Tags' }
                env: { type: object, minProperties: 1, additionalProperties: { type: string } }
      responses:
        '200':
          description: The pool.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pool' }
    get:
      operationId: listPools
      parameters:
        - { name: tags, in: query, style: deepObject, explode: true, schema: { $ref: '#/components/schemas/Tags' } }
      responses:
        '200':
          description: The pool.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Pool' }
components:
  schemas:
    Tags:
      type: object
      maxProperties: 50
      additionalProperties: { type: string }
    Pool:
      type: object
      required: [counts]
      properties:
        tags: { $ref: '#/components/schemas/Tags' }
        counts: { type: object, additionalProperties: { type: integer, format: int64 } }
        labels: { type: object, nullable: true, additionalProperties: { type: string } }
`;

/** The maps config, on v1 or v2. */
const buildMapsConfig = (isV2: boolean): string =>
  buildFormatsConfig('      create: post /pools\n      list: get /pools\n', isV2).replace(
    '  disks:\n    models: { disk: Disk }',
    '  pools:\n    models: { pool: Pool }',
  );

/** The v2 maps SDK's Go test: maps decode, and encode in a JSON body and the query string. */
const v2MapsGoTest = `package diskco_test

import (
	"encoding/json"
	"testing"

	"example.invalid/diskco-go"
)

func TestMaps(t *testing.T) {
	var pool diskco.Pool
	if err := json.Unmarshal([]byte(\`{"tags":{"team":"a"},"counts":{"running":9007199254740993},"labels":null}\`), &pool); err != nil {
		t.Fatal(err)
	}
	if pool.Tags["team"] != "a" || pool.Counts["running"] != 9007199254740993 || pool.JSON.Labels.Valid() {
		t.Fatalf("pool %#v", pool)
	}
	encoded, err := json.Marshal(diskco.PoolNewParams{Tags: map[string]string{"team": "a"}, Env: map[string]string{"A": "b"}})
	if err != nil || string(encoded) != \`{"env":{"A":"b"},"tags":{"team":"a"}}\` {
		t.Fatalf("params %s %v", encoded, err)
	}
	query, err := diskco.PoolListParams{Tags: map[string]string{"team": "a"}}.URLQuery()
	if err != nil || query.Encode() != "tags%5Bteam%5D=a" {
		t.Fatalf("query %s %v", query.Encode(), err)
	}
}
`;

/** The v1 maps SDK's Go test: maps decode, and encode in a JSON body. */
const v1MapsGoTest = `package diskco_test

import (
	"encoding/json"
	"testing"

	"example.invalid/diskco-go"
)

func TestMaps(t *testing.T) {
	var pool diskco.Pool
	if err := json.Unmarshal([]byte(\`{"tags":{"team":"a"},"counts":{"running":7},"labels":null}\`), &pool); err != nil {
		t.Fatal(err)
	}
	if pool.Tags["team"] != "a" || pool.Counts["running"] != 7 {
		t.Fatalf("pool %#v", pool)
	}
	encoded, err := json.Marshal(diskco.PoolNewParams{Tags: diskco.F(map[string]string{"team": "a"})})
	if err != nil || string(encoded) != \`{"tags":{"team":"a"}}\` {
		t.Fatalf("params %s %v", encoded, err)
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

describe('formats and maps on both Go surfaces (M7 task 636, GH1, GA1, GO2)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-formats-'));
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
   * Writes an SDK with its Go test, and checks it is gofmt-canonical, vets and its test passes.
   *
   * @param model - the SDK model.
   * @param name - the scratch directory's name.
   * @param goTest - the Go test laid beside it.
   * @param path - the file to return.
   * @returns the written file at `path`.
   */
  async function writeAndTest(
    model: ISdkModel,
    name: string,
    goTest: string,
    path = 'disk.go',
  ): Promise<string> {
    requireGoModuleCache(repositoryRoot);
    const files = await goWriter.write(model, context);
    const directory = join(root, name);
    writeTree(directory, files);
    writeFileSync(join(directory, 'formats_test.go'), goTest);
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf('string');
    return files.find((file) => file.path === path)?.content ?? '';
  }

  it(
    'GH1: writes an int64 property as int64, and a date-time one as a tagged time.Time (v2)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const v2Spec = formatsSpec
        .replace('        day: { type: string, format: date }\n', '')
        .replace('headway, day]', 'headway]')
        .replace('        headway: { type: integer, format: int32 }\n', '')
        .replace('data, headway]', 'data]');
      const model = await buildModel(
        v2Spec
          .replace(
            '        - { name: lon, in: query, schema: { type: number, format: float } }\n',
            '',
          )
          .replace(
            '        - { name: day, in: query, schema: { type: string, format: date } }\n',
            '',
          )
          .replace(
            '        - { name: since, in: query, schema: { type: string, format: date-time } }\n',
            '',
          ),
        buildFormatsConfig('      create: post /disks\n      list: get /disks\n', true),
      );

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const source = await writeAndTest(model, 'formats-v2', v2GoTest.replace(',"headway":7', ''));
      for (const field of [
        /SizeBytes +int64 +`json:"size_bytes" api:"required"`/,
        /UsedBytes +int64 +`json:"used_bytes" api:"nullable"`/,
        /Ratio +float64 +`json:"ratio"`/,
        /CreatedAt +time\.Time +`json:"created_at" api:"required" format:"date-time"`/,
        /EndedAt +time\.Time +`json:"ended_at" api:"nullable" format:"date-time"`/,
        /Data +string +`json:"data" api:"required" format:"byte"`/,
        /ReclaimBytes +int64 +`json:"reclaim_bytes" api:"required"`/,
        /CPUs +param\.Opt\[int64\] +`json:"cpus,omitzero"`/,
        /Lat +float64 +`query:"lat" api:"required" json:"-"`/,
        /Time +param\.Opt\[int64\] +`query:"time,omitzero" json:"-"`/,
      ]) {
        expect(source).toMatch(field);
      }
    },
  );

  it('GH1: refuses an optional byte params field on v2 (no pin shows one), and writes a date-time one since M18 task 1338', async () => {
    const refusedSpec = formatsSpec.replace(
      '                data: { type: string, format: byte }\n',
      '                data: { type: string, format: byte }\n                starts_at: { type: string, format: date-time }\n                note: { type: string, format: byte }\n',
    );
    const model = await buildModel(
      refusedSpec,
      buildFormatsConfig('      create: post /disks\n      list: get /disks\n', true),
    );

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method disks.create: body parameter note',
      'method disks.list: query parameter lon',
      // A date-time query field (`since`) is written since M18 task 1422, and a date one and a date
      // property (`day`) by the same rules (UNCONFIRMED on v2).
    ]);
  });

  it(
    'GO2: writes int64, int32, double and float untagged and date, date-time tagged on v1, in a response, a JSON body and the query',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const model = await buildModel(
        formatsSpec
          .replace(
            '                data: { type: string, format: byte }\n',
            '                born: { type: string, format: date }\n',
          )
          .replace('required: [reclaim_bytes, data]', 'required: [reclaim_bytes, born]')
          .replace('        data: { type: string, format: byte }\n', '')
          .replace('created_at, data, headway', 'created_at, headway'),
        buildFormatsConfig('      create: post /disks\n      list: get /disks\n', false),
      );

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const source = await writeAndTest(model, 'formats-v1', v1GoTest);
      for (const field of [
        /Headway +int64 +`json:"headway" api:"required"`/,
        /Day +time\.Time +`json:"day" api:"required" format:"date"`/,
        /Lat +param\.Field\[float64\] +`query:"lat" api:"required"`/,
        /Lon +param\.Field\[float64\] +`query:"lon"`/,
        /Time +param\.Field\[int64\] +`query:"time"`/,
        /Day +param\.Field\[time\.Time\] +`query:"day" format:"date"`/,
        /Born +param\.Field\[time\.Time\] +`json:"born" api:"required" format:"date"`/,
      ]) {
        expect(source).toMatch(field);
      }
    },
  );
  it(
    'GH1: writes a map as map[string]T in a response, a JSON body and the query string (v2)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const model = await buildModel(mapsSpec, buildMapsConfig(true));

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const source = await writeAndTest(model, 'maps-v2', v2MapsGoTest, 'pool.go');
      for (const field of [
        /Counts +map\[string\]int64 +`json:"counts" api:"required"`/,
        /Labels +map\[string\]string +`json:"labels" api:"nullable"`/,
        /Tags +map\[string\]string +`json:"tags"`/,
        /Env +map\[string\]string +`json:"env,omitzero"`/,
        /Tags +map\[string\]string +`json:"tags,omitzero"`/,
        /Tags +map\[string\]string +`query:"tags,omitzero" json:"-"`/,
      ]) {
        expect(source).toMatch(field);
      }
      expect(source).not.toMatch(/type Tags /);
    },
  );

  it(
    'GO2: writes a map as map[string]T in a response and param.Field[map[string]T] in a JSON body (v1)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      const model = await buildModel(
        mapsSpec.replace(/ {4}get:\n[\s\S]*?(?=components:)/, ''),
        buildMapsConfig(false).replace('      list: get /pools\n', ''),
      );

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const source = await writeAndTest(model, 'maps-v1', v1MapsGoTest, 'pool.go');
      for (const field of [
        /Counts +map\[string\]int64 +`json:"counts" api:"required"`/,
        /Labels +map\[string\]string +`json:"labels" api:"nullable"`/,
        /Tags +map\[string\]string +`json:"tags"`/,
        /Tags +param\.Field\[map\[string\]string\] +`json:"tags"`/,
      ]) {
        expect(source).toMatch(field);
      }
    },
  );

  it('GH1: refuses the maps no pin shows: nullable, formatted or object values, properties beside them, a v1 list of maps, a v1 query map', async () => {
    const refusedSpec = mapsSpec.replace(
      '        labels: { type: object, nullable: true, additionalProperties: { type: string } }\n',
      [
        '        labels: { type: object, nullable: true, additionalProperties: { type: string } }',
        '        maybe: { type: object, additionalProperties: { type: string, nullable: true } }',
        '        stamps: { type: object, additionalProperties: { type: string, format: date-time } }',
        '        policies: { type: object, additionalProperties: { type: object, properties: { source: { type: string } } } }',
        '        mixed: { type: object, properties: { name: { type: string } }, additionalProperties: { type: string } }',
        '        listed: { type: array, items: { type: object, additionalProperties: { type: string } } }',
        '',
      ].join('\n'),
    );
    const describeShapes = async (isV2: boolean): Promise<string[]> =>
      goWriter
        .inspect(await buildModel(refusedSpec, buildMapsConfig(isV2)))
        .shapes.map(({ description }) => description);

    // Since M18 task 1423 a response map of inline objects (`policies`) is written, not refused (both surfaces).
    // A list of maps (`listed`) is written on v2 (UNCONFIRMED).
    expect(await describeShapes(true)).toEqual([
      'model Pool: property maybe',
      'model Pool: property mixed',
      'model Pool: property stamps',
    ]);
    expect(await describeShapes(false)).toEqual([
      'method pools.list: query parameter tags',
      'model Pool: property listed',
      'model Pool: property maybe',
      'model Pool: property mixed',
      'model Pool: property stamps',
    ]);
  });
});
