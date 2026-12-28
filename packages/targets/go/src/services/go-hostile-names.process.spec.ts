import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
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
 * Body and response property names holding each character that ends a raw struct tag (a
 * backquote) or a quoted tag value (a quote, a backslash, a line break).
 */
const propertyNames = ['tick`name', 'quote"name', 'back\\slash', 'line\nbreak'];

/**
 * A description as a YAML `|` block writes it: it ends in a line break, so the comment written from it
 * must not end in an empty `//` line (M18 task 1305).
 */
const blockDescription = 'The name, as a block scalar writes it.\n';

/** A query parameter's name holding all four at once. */
const queryName = 'q`u"e\\r\ny';

/** A header parameter's name holding a quote and a backslash (v2 only: v1 writes no header field). */
const headerName = 'x-say-"hi"\\';

/** The open enum a v2 header field is a list of (`ParamHeaderService`). */
const featureSchema = {
  anyOf: [
    { type: 'string' },
    { type: 'string', enum: ['alpha', 'beta'], 'x-stainless-nominal': false },
  ],
};

/** The `Thing` response, which every method answers with. */
const thingResponses = {
  '200': {
    description: 'The thing.',
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Thing' } } },
  },
};

/**
 * The spec as JSON, which YAML reads as is, so the names need no YAML quoting.
 *
 * @param isV2 - whether the SDK is on the v2 surface, which alone takes the header field.
 * @returns the `openapi.yml`.
 */
const toSpec = (isV2: boolean): string =>
  JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Hostile names API', version: '1.0.0' },
    paths: {
      '/things': {
        get: {
          operationId: 'listThings',
          parameters: [{ name: queryName, in: 'query', schema: { type: 'string' } }],
          responses: thingResponses,
        },
        post: {
          operationId: 'createThing',
          parameters: isV2
            ? [
                {
                  name: headerName,
                  in: 'header',
                  schema: { type: 'array', items: { $ref: '#/components/schemas/Feature' } },
                },
              ]
            : [],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: Object.fromEntries(
                    propertyNames.map((name) => [name, { type: 'string' }]),
                  ),
                },
              },
            },
          },
          responses: thingResponses,
        },
      },
    },
    components: {
      schemas: {
        ...(isV2 ? { Feature: featureSchema } : {}),
        Thing: {
          type: 'object',
          description: blockDescription,
          properties: Object.fromEntries(
            propertyNames.map((name) => [name, { type: 'string', description: blockDescription }]),
          ),
        },
      },
    },
  });

/**
 * The config on a surface.
 *
 * @param isV2 - whether it selects the v2 surface.
 * @returns the `stainless.yml`.
 */
const toConfig = (isV2: boolean): string => `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  things:
    models: { ${isV2 ? 'feature: Feature, ' : ''}thing: Thing }
    methods:
      list: get /things
      create: post /things
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: ${String(isV2)} } }
`;

/**
 * The tag values each struct must read back, by struct and tag key, sorted as Go sorts them.
 *
 * @param isV2 - whether the SDK is on the v2 surface, which alone has the header field.
 * @returns the names, as JSON.
 */
const toExpectedNames = (isV2: boolean): string =>
  JSON.stringify({
    'params json': [...propertyNames].sort(),
    'params query': [queryName],
    'response json': [...propertyNames].sort(),
    ...(isV2 ? { 'params header': [headerName] } : {}),
  });

/** A Go test that reads every struct tag back with `reflect.StructTag.Lookup`, as encoding/json does. */
const tagsGoTest = [
  'package hostco_test',
  '',
  'import (',
  '\t"encoding/json"',
  '\t"os"',
  '\t"reflect"',
  '\t"sort"',
  '\t"strings"',
  '\t"testing"',
  '',
  '\t"example.invalid/hostco-go"',
  ')',
  '',
  'func tagValues(value any, key string) []string {',
  '\tnames := []string{}',
  '\tstructType := reflect.TypeOf(value)',
  '\tfor i := 0; i < structType.NumField(); i++ {',
  '\t\tif name, ok := structType.Field(i).Tag.Lookup(key); ok && name != "-" {',
  '\t\t\tnames = append(names, strings.Split(name, ",")[0])',
  '\t\t}',
  '\t}',
  '\tsort.Strings(names)',
  '\treturn names',
  '}',
  '',
  'func TestTagsReadBack(t *testing.T) {',
  '\tdata, err := os.ReadFile("names.json")',
  '\tif err != nil {',
  '\t\tt.Fatal(err)',
  '\t}',
  '\tvar want map[string][]string',
  '\tif err := json.Unmarshal(data, &want); err != nil {',
  '\t\tt.Fatal(err)',
  '\t}',
  '\tgot := map[string][]string{',
  '\t\t"params header": tagValues(hostco.ThingNewParams{}, "header"),',
  '\t\t"params json":   tagValues(hostco.ThingNewParams{}, "json"),',
  '\t\t"params query":  tagValues(hostco.ThingListParams{}, "query"),',
  '\t\t"response json": tagValues(hostco.Thing{}, "json"),',
  '\t}',
  '\tfor key, names := range want {',
  '\t\tif !reflect.DeepEqual(got[key], names) {',
  '\t\t\tt.Errorf("%s read back as %q, want %q", key, got[key], names)',
  '\t\t}',
  '\t}',
  '}',
  '',
].join('\n');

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

describe.each([
  ['v2', true],
  ['v1', false],
])('spec names that end a Go literal, on the %s Go surface', (_surface, isV2) => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-hostile-names-'));
    writeFileSync(join(root, 'openapi.yml'), toSpec(isV2));
    writeFileSync(join(root, 'stainless.yml'), toConfig(isV2));
    files = await goWriter.write(await buildFixtureModel(root, ['go']), context);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('writes a backquoted name as an interpreted tag and an ordinary one as a raw tag', () => {
    const source = files.find((file) => file.path === 'thing.go')?.content ?? '';

    expect(source).toContain('"json:\\"tick`name');
    expect(source).toContain('`json:"quote\\"name');
    expect(source).toContain('`json:"back\\\\slash');
    expect(source).toContain('`json:"line\\nbreak');
  });

  it('ends a field comment on its text, never on an empty // line', () => {
    const source = files.find((file) => file.path === 'thing.go')?.content ?? '';
    const lines = source.split('\n').map((line) => line.trim());
    const strayEndings = lines.filter(
      (line, index) => line === '//' && !(lines[index + 1] ?? '').startsWith('//'),
    );

    expect(lines).toContain('// The name, as a block scalar writes it.');
    expect(strayEndings).toEqual([]);
  });

  it(
    'the SDK is gofmt-canonical, vets clean, and reads every tag back to the spec name (go test)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);

      const directory = join(root, 'sdk');
      writeTree(directory, files);
      writeFileSync(join(directory, 'names.json'), toExpectedNames(isV2));
      writeFileSync(join(directory, 'tags_test.go'), tagsGoTest);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );
});
