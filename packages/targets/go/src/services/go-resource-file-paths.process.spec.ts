import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { IOutputFile } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { reservedGoFileStems } from '../constants/go-resource-file-stem.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import {
  buildShapeModel,
  checkShapeSdk,
  createShapeWriter,
  toShapeGoTarget,
  writeShapeSdk,
} from '../test-support/go-shape-sdk.spec-support.js';

/** The names of resources whose files would take one path, or a path the SDK already uses. */
const resourceNames = ['foo_bar', 'foobar', 'client', 'usage', 'pet'];

/** Every resource the spec holds, one more that shares the name `foobar` among them. */
const specResourceNames = [...resourceNames, 'fo_o_bar'];

/** One `get` per resource, each at a path of its own. */
const resourcesSpec = [
  'openapi: 3.0.3',
  'info: { title: Petstore, version: 1.0.0 }',
  'paths:',
  ...specResourceNames.map(
    (name) =>
      `  /${name}/ping: { get: { operationId: ${name}, responses: { '200': { description: ok, content: { application/json: { schema: { type: string } } } } } } }`,
  ),
  '',
].join('\n');

/**
 * The config, on one surface: the README's `default` example writes `client_test.go`, and its
 * `headline` one `usage_test.go`.
 *
 * @param surface - the surface written.
 * @param names - the resources, in config order.
 * @param hasUsageExample - whether the `headline` example is set.
 * @returns the `stainless.yml`.
 */
function toResourcesConfig(
  surface: GoSurface,
  names: readonly string[],
  hasUsageExample: boolean,
): string {
  return [
    'organization: { name: petstore }',
    'environments: { production: https://petstore.invalid }',
    'resources:',
    ...names.map((name) => `  ${name}: { methods: { ping: get /${name}/ping } }`),
    'readme:',
    '  example_requests:',
    '    default: { endpoint: get /pet/ping, params: {} }',
    ...(hasUsageExample ? ['    headline: { endpoint: get /pet/ping, params: {} }'] : []),
    toShapeGoTarget(surface),
  ].join('\n');
}

/** Writes the SDK of the resources, and gives its files. */
async function writeResources(
  surface: GoSurface,
  names: readonly string[] = resourceNames,
  hasUsageExample = true,
): Promise<readonly IOutputFile[]> {
  const config = toResourcesConfig(surface, names, hasUsageExample);
  const model = await buildShapeModel(resourcesSpec, config);
  return writeShapeSdk(createShapeWriter(), model);
}

/** The path of the one file that declares a service, or `undefined`. */
function findServicePath(files: readonly IOutputFile[], service: string): string | undefined {
  return files.find(({ content }) => content.includes(`\ntype ${service} struct {`))?.path;
}

/** A Go test that calls both resources that share a name but for its underscore. */
const bothResourcesTest = `package petstore_test

import (
	"testing"

	"example.invalid/petstore-go"
)

func TestBothResources(t *testing.T) {
	client := petstore.NewClient()
	_, _ = client.FooBar.Ping, client.Foobar.Ping
}
`;

describe.each([GoSurface.v1, GoSurface.v2])(
  'resources whose files would share a path on %s (M8 task 736)',
  (surface) => {
    it('writes every file at a path of its own, compared without case', async () => {
      const paths = (await writeResources(surface)).map(({ path }) => path.toLowerCase());

      expect(paths.filter((path, index) => paths.indexOf(path) !== index)).toEqual([]);
    });

    it('keeps the plain name for the resource that is called it, and moves only what clashes', async () => {
      const files = await writeResources(surface);

      expect(findServicePath(files, 'FooBarService')).toBe('foobar_.go');
      expect(findServicePath(files, 'FoobarService')).toBe('foobar.go');
      expect(findServicePath(files, 'ClientService')).toBe('client_.go');
      expect(findServicePath(files, 'UsageService')).toBe('usage.go');
      expect(findServicePath(files, 'PetService')).toBe('pet.go');
      expect(files.map(({ path }) => path).filter((path) => path.endsWith('_test.go'))).toEqual(
        expect.arrayContaining([
          'client__test.go',
          'client_test.go',
          'foobar__test.go',
          'foobar_test.go',
          'pet_test.go',
          'usage__test.go',
          'usage_test.go',
        ]),
      );
    });

    it('writes each service to the same file whatever the order of the resources', async () => {
      const services = ['FooBar', 'FoOBar', 'Foobar', 'Client', 'Usage', 'Pet'];
      const orders = [
        ['foo_bar', 'fo_o_bar', 'foobar', 'client', 'usage', 'pet'],
        ['pet', 'usage', 'client', 'foobar', 'fo_o_bar', 'foo_bar'],
        ['fo_o_bar', 'client', 'foo_bar', 'pet', 'foobar', 'usage'],
      ];
      const written = [];
      for (const names of orders) {
        const files = await writeResources(surface, names);
        written.push(services.map((name) => findServicePath(files, `${name}Service`)));
      }

      expect(written[0]).toEqual([
        'foobar_2.go',
        'foobar_.go',
        'foobar.go',
        'client_.go',
        'usage.go',
        'pet.go',
      ]);
      expect(written[1]).toEqual(written[0]);
      expect(written[2]).toEqual(written[0]);
    });

    it('keeps usage_test.go for a usage resource when the SDK writes no usage test of its own', async () => {
      const files = await writeResources(surface, ['usage', 'pet'], false);
      const paths = files.map(({ path }) => path);

      expect(files.find(({ path }) => path === 'usage_test.go')?.content).toContain(
        'func TestUsagePing(',
      );
      expect(paths).not.toContain('usage__test.go');
    });

    it('links api.md to the file each resource is written to', async () => {
      const config = toResourcesConfig(surface, resourceNames, true);
      const model = await buildShapeModel(resourcesSpec, config);
      const { languageProfile } = createShapeWriter();

      expect(languageProfile.listWrittenResources(model).map(({ filePath }) => filePath)).toEqual([
        'foobar_.go',
        'foobar.go',
        'client_.go',
        'usage.go',
        'pet.go',
      ]);
    });

    it(
      'compiles with both resources on the client, gofmt- and vet-clean',
      { timeout: goColdBuildTimeoutMs },
      async () => {
        await expect(
          checkShapeSdk(await writeResources(surface), 'both_test.go', bothResourcesTest),
        ).resolves.toEqual([]);
      },
    );
  },
);

describe('the stems the SDK keeps for itself', () => {
  it('names every root Go file the runtime ships', () => {
    const runtimeDirectory = fileURLToPath(new URL('../../runtime/', import.meta.url));
    const rootStems = ['common', 'v1', 'v2', 'optional'].flatMap((layer) =>
      readdirSync(`${runtimeDirectory}${layer}`)
        .filter((name) => name.endsWith('.go') && !name.endsWith('_test.go'))
        .map((name) => name.replace(/\.go$/u, '')),
    );

    expect([...reservedGoFileStems]).toEqual(expect.arrayContaining(rootStems));
  });
});
