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

/** One `get` per resource, each at a path of its own. */
const resourcesSpec = [
  'openapi: 3.0.3',
  'info: { title: Petstore, version: 1.0.0 }',
  'paths:',
  ...resourceNames.map(
    (name) =>
      `  /${name}/ping: { get: { operationId: ${name}, responses: { '200': { description: ok, content: { application/json: { schema: { type: string } } } } } } }`,
  ),
  '',
].join('\n');

/**
 * The config, on one surface: the README's example is written, so `client_test.go` and
 * `usage_test.go` are too.
 *
 * @param surface - the surface written.
 * @param names - the resources, in config order.
 * @returns the `stainless.yml`.
 */
function toResourcesConfig(surface: GoSurface, names: readonly string[]): string {
  return [
    'organization: { name: petstore }',
    'environments: { production: https://petstore.invalid }',
    'resources:',
    ...names.map((name) => `  ${name}: { methods: { ping: get /${name}/ping } }`),
    'readme:',
    '  example_requests:',
    '    default: { endpoint: get /pet/ping, params: {} }',
    '    headline: { endpoint: get /pet/ping, params: {} }',
    toShapeGoTarget(surface),
  ].join('\n');
}

/** Writes the SDK of the resources, and gives its files. */
async function writeResources(
  surface: GoSurface,
  names: readonly string[] = resourceNames,
): Promise<readonly IOutputFile[]> {
  const model = await buildShapeModel(resourcesSpec, toResourcesConfig(surface, names));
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

    it('keeps the first resource its name, and moves only what clashes', async () => {
      const files = await writeResources(surface);

      expect(findServicePath(files, 'FooBarService')).toBe('foobar.go');
      expect(findServicePath(files, 'FoobarService')).toBe('foobar_2.go');
      expect(findServicePath(files, 'ClientService')).toBe('client_2.go');
      expect(findServicePath(files, 'UsageService')).toBe('usage.go');
      expect(findServicePath(files, 'PetService')).toBe('pet.go');
      expect(files.map(({ path }) => path).filter((path) => path.endsWith('_test.go'))).toEqual(
        expect.arrayContaining([
          'client_2_test.go',
          'client_test.go',
          'foobar_2_test.go',
          'foobar_test.go',
          'pet_test.go',
          'usage_2_test.go',
          'usage_test.go',
        ]),
      );
    });

    it('links api.md to the file each resource is written to', async () => {
      const model = await buildShapeModel(resourcesSpec, toResourcesConfig(surface, resourceNames));
      const { languageProfile } = createShapeWriter();

      expect(languageProfile.listWrittenResources(model).map(({ filePath }) => filePath)).toEqual([
        'foobar.go',
        'foobar_2.go',
        'client_2.go',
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

    expect([...reservedGoFileStems.source]).toEqual(expect.arrayContaining(rootStems));
  });
});
