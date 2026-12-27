import { readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

import type { IFixtureSource } from './interfaces/i-determinism-manifest.ts';

/** The file `stainlex init` reads in the `init` fixture; the fixture's other files are never copied. */
const initSpecFileName = 'openapi3.yaml';

/** The docs fixtures: a real spec each, with its SDKs, the CLI, the docs site and the published spec. */
export const docsFixtureNames: readonly string[] = ['petstore-v3', 'spotify', 'honcho'];

/**
 * The fixtures of the generated MCP server (M9 task 764), each with the folder of `test/fixtures/openapi/` its spec is in:
 * a real API each, and Spotify again with the Cloudflare Worker, the Docker image and OAuth.
 */
export const mcpFixtures: ReadonlyMap<string, string> = new Map([
  ['petstore-v3', 'petstore-v3'],
  ['spotify', 'spotify'],
  ['spotify-full', 'spotify'],
  ['honcho', 'honcho'],
]);

/**
 * The fixtures whose built SDK is hashed, in a fixed order: the TypeScript fixtures, the conformance
 * fixtures (sorted by name), then one fixture per other writer (Python, Go, the CLI), the `init` output, the
 * Postman collection fixtures (F49, task 1409), the docs fixtures as a docs site and as published specs (M20
 * task 1563), and the MCP fixtures (M9 task 764).
 *
 * `test/fixtures/openapi/remote*` is left out on purpose: it reads the network.
 *
 * @param repositoryRoot - the repository's absolute path.
 * @returns each fixture's manifest key, source directory and, for the `init` fixture, its spec file.
 */
export function listDeterminismFixtures(repositoryRoot: string): IFixtureSource[] {
  const fixtures = join(repositoryRoot, 'test/fixtures');
  const conformanceFixtures = join(repositoryRoot, 'packages/conformance/fixtures');
  const withConfig = (name: string, target: string): IFixtureSource => ({
    name,
    directory: join(fixtures, name),
    target,
    initSpecFileName: null,
    postmanSpecFileName: null,
    dependencyTargets: [],
  });
  const conformance = readdirSync(conformanceFixtures, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({
      name: `conformance/${name}`,
      directory: join(conformanceFixtures, name),
      target: 'typescript',
      initSpecFileName: null,
      postmanSpecFileName: null,
      dependencyTargets: [],
    }));
  return [
    ...['acme/m0', 'acme/m1', 'readme', 'endpoints-30'].map((name) =>
      withConfig(name, 'typescript'),
    ),
    ...conformance,
    withConfig('determinism/python', 'python'),
    withConfig('determinism/go', 'go'),
    // The CLI's checks need the Go SDK of the same run.
    { ...withConfig('cli-acceptance', 'cli'), dependencyTargets: ['go'] },
    {
      name: 'init/petstore-swagger2',
      directory: join(fixtures, 'openapi/petstore-swagger2'),
      target: 'typescript',
      initSpecFileName,
      postmanSpecFileName: null,
      dependencyTargets: [],
    },
    ...listPostmanFixtures(fixtures, conformanceFixtures),
    ...listDocsFixtures(fixtures),
    ...[...mcpFixtures].map(([name, specName]) => ({
      ...withConfig(`mcp/${name}`, 'typescript'),
      specDirectory: join(fixtures, 'openapi', specName),
    })),
  ];
}

/**
 * The Postman collection fixtures (F49, task 1409).
 *
 * @param fixtures - the test fixtures' directory.
 * @param conformanceFixtures - the conformance fixtures' directory.
 * @returns each fixture, in a fixed order.
 */
function listPostmanFixtures(fixtures: string, conformanceFixtures: string): IFixtureSource[] {
  return [
    {
      name: 'postman/petstore-swagger2',
      directory: join(fixtures, 'openapi/petstore-swagger2'),
      postmanSpecFileName: initSpecFileName,
    },
    {
      name: 'postman/monitor-cards',
      directory: join(fixtures, 'monitor/cards'),
      postmanSpecFileName: null,
    },
    { name: 'postman/acme-m1', directory: join(fixtures, 'acme/m1'), postmanSpecFileName: null },
    ...['auth', 'auth-oauth', 'pagination'].map((name) => ({
      name: `postman/conformance-${name}`,
      directory: join(conformanceFixtures, name),
      postmanSpecFileName: null,
    })),
  ].map((fixture): IFixtureSource => ({
    ...fixture,
    target: 'postman',
    initSpecFileName: null,
    dependencyTargets: [],
  }));
}

/**
 * The docs fixtures of M20 task 1562, whose specs are those of `test/fixtures/openapi/`.
 *
 * @param fixtures - the test fixtures' directory.
 * @returns each fixture as the docs target's, then each as the OpenAPI target's.
 */
function listDocsFixtures(fixtures: string): IFixtureSource[] {
  return ['docs', 'openapi'].flatMap((target) =>
    docsFixtureNames.map((name) => ({
      name: `${target}/${name}`,
      directory: join(fixtures, 'docs', name),
      target,
      initSpecFileName: null,
      postmanSpecFileName: null,
      dependencyTargets: [],
      specDirectory: join(fixtures, 'openapi', name),
    })),
  );
}

/**
 * Returns the directory holding a `postman/*` fixture's goldens: the one place the path is derived, for the golden
 * spec and `tools/regenerate-postman-goldens.mjs`.
 *
 * @param repositoryRoot - the repository's absolute path.
 * @param fixture - a fixture of the `postman` target.
 * @returns `test/fixtures/postman/<fixture>/expected`.
 */
export function resolvePostmanGoldenDirectory(
  repositoryRoot: string,
  fixture: IFixtureSource,
): string {
  return join(repositoryRoot, 'test/fixtures/postman', basename(fixture.name), 'expected');
}
