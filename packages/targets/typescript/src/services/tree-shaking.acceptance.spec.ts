import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ISdkModel } from '@stainlex/sdk-model';
import { UnwritableShapeKind, type IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { buildModel, typeScriptWriter } from '../test-support/sdk-pipeline.spec-support.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

/** A spec with a resource, a resource with a sub-resource, and a client method. */
const specYaml = `openapi: 3.1.0
info: { title: Acme, version: 1.0.0 }
paths:
  /characters/{character_id}:
    get:
      operationId: getCharacter
      parameters:
        - { name: character_id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Character' }
  /teams/{team_id}:
    get:
      operationId: getTeam
      parameters:
        - { name: team_id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Character' }
  /teams/{team_id}/logo:
    get:
      operationId: getLogo
      parameters:
        - { name: team_id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Character' }
  /other:
    get:
      operationId: other
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Character' }
  /health:
    get:
      operationId: health
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Character' }
components:
  schemas:
    Character:
      type: object
      required: [id]
      properties:
        id: { type: string }
`;

/**
 * Writes the config of the spec above, with `enable_treeshaking` as given and the extra resources
 * added after `teams`.
 */
const buildConfig = (
  treeShaking: string,
  extraResources = '',
): string => `organization: { name: acme, docs: https://docs.acme.example, contact: dev@acme.example }
environments: { production: https://api.acme.example }
resources:
  $client:
    methods:
      health: get /health
  characters:
    description: Operations related to characters
    methods:
      retrieve: get /characters/{character_id}
  teams:
    methods:
      retrieve: get /teams/{team_id}
    subresources:
      logo:
        methods:
          retrieve: get /teams/{team_id}/logo
${extraResources}targets:
  typescript: { package_name: acme${treeShaking} }
`;

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-tree-shaking-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/** The model of the spec above under one config. */
const buildTreeShakingModel = (config: string): Promise<ISdkModel> =>
  buildModel(temporaryDirectory, specYaml, config);

/** Writes the SDK of the spec above under one config. */
async function writeSdk(config: string): Promise<readonly IOutputFile[]> {
  return typeScriptWriter.write(await buildTreeShakingModel(config), {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
}

/** Finds one written file's contents, failing the test when it is missing. */
function readWritten(files: readonly IOutputFile[], path: string): string {
  const found = files.find((file) => file.path === path);
  if (found === undefined) {
    throw new Error(`nothing was written at ${path}`);
  }
  return found.content;
}

describe('enable_treeshaking (F21, M5c task 507)', () => {
  it('off, written as unset, and false write exactly the files of an SDK without the option', async () => {
    const unset = await writeSdk(buildConfig(''));
    const off = await writeSdk(buildConfig(', options: { enable_treeshaking: false }'));

    expect(off).toEqual(unset);
    expect(unset.some(({ path }) => path === 'src/tree-shakable.ts')).toBe(false);
    expect(readWritten(unset, 'src/core/resource.ts')).not.toContain('_key');
    expect(readWritten(unset, 'src/resources/characters.ts')).not.toContain('BaseCharacters');
  });

  describe('on', () => {
    const treeShakingConfig = buildConfig(', options: { enable_treeshaking: true }');

    it('splits a resource into its base class and the class that extends it, with the _key', async () => {
      const files = await writeSdk(treeShakingConfig);
      const characters = readWritten(files, 'src/resources/characters.ts');

      expect(characters).toContain('export class BaseCharacters extends APIResource {');
      expect(characters).toContain(
        "static override readonly _key: readonly ['characters'] = Object.freeze(['characters'] as const);",
      );
      expect(characters).toContain('export class Characters extends BaseCharacters {}');
      expect(characters.match(/Operations related to characters/g)).toHaveLength(2);
    });

    it('keeps the sub-resource properties on the class that extends, and sets both classes on the parent', async () => {
      const files = await writeSdk(treeShakingConfig);
      const teams = readWritten(files, 'src/resources/teams/teams.ts');
      const logo = readWritten(files, 'src/resources/teams/logo.ts');

      expect(teams).toMatch(/export class BaseTeams extends APIResource \{\s+static override/);
      expect(teams).toMatch(
        /export class Teams extends BaseTeams \{\s+logo: LogoAPI\.Logo = new LogoAPI\.Logo\(this\._client\);\s+\}/,
      );
      expect(teams).toMatch(/Teams\.Logo = LogoAPI\.Logo;\s+Teams\.BaseLogo = LogoAPI\.BaseLogo;/);
      expect(teams).toContain('export import BaseLogo = LogoAPI.BaseLogo;');
      expect(logo).toContain(
        "readonly ['teams', 'logo'] = Object.freeze(['teams', 'logo'] as const);",
      );
      expect(logo).toContain('export class Logo extends BaseLogo {}');
    });

    it('exports each base class right after its class, and moves the client statics to the client class', async () => {
      const files = await writeSdk(treeShakingConfig);
      const resourceIndex = readWritten(files, 'src/resources/index.ts');
      const teamsIndex = readWritten(files, 'src/resources/teams/index.ts');
      const client = readWritten(files, 'src/client.ts');

      expect(resourceIndex).toMatch(/Characters,\s+BaseCharacters,/);
      expect(resourceIndex).toMatch(/Teams,\s+BaseTeams,/);
      expect(teamsIndex).toMatch(/Logo,\s+BaseLogo,/);
      expect(readWritten(files, 'src/index.ts')).toContain('BaseAcme');
      expect(client).toMatch(/export class Acme extends BaseAcme \{\s+static Acme = this;/);
      expect(client).not.toMatch(
        /export class BaseAcme \{[^]*static Acme = this;[^]*export class Acme/,
      );
    });

    it('ships the tree-shakable module and the _key, with the client name', async () => {
      const files = await writeSdk(treeShakingConfig);
      const treeShakable = readWritten(files, 'src/tree-shakable.ts');

      expect(treeShakable).toContain('export type PartialAcme<');
      expect(treeShakable).toContain('new BaseAcme(options)');
      // The generator's own file header names stainlex; nothing after it may.
      expect(treeShakable.split('\n').slice(1).join('\n')).not.toMatch(
        /stainlex|<package>|\bG20\b|task [0-9]+|e335bef/i,
      );
      expect(readWritten(files, 'src/core/resource.ts')).toContain(
        'static readonly _key: readonly string[] = [];',
      );
      expect(treeShakable).not.toContain('@stainlex-slot');
    });

    it('adds ./tree-shakable to the package exports, which the exports map derives from the written paths', async () => {
      const packageJson = readWritten(await writeSdk(treeShakingConfig), 'package.json');
      const withoutOption = readWritten(await writeSdk(buildConfig('')), 'package.json');

      expect(packageJson).toContain('"./tree-shakable"');
      expect(withoutOption).not.toContain('"./tree-shakable"');
    });

    it('runs each resource test file against the full client and against the base class', async () => {
      const files = await writeSdk(treeShakingConfig);
      const characters = readWritten(files, 'tests/api-resources/characters.test.ts');
      const logo = readWritten(files, 'tests/api-resources/teams/logo.test.ts');

      expect(characters).toContain("import { BaseCharacters } from 'acme/resources/characters';");
      expect(characters).toContain(
        "import { createClient, type PartialAcme } from 'acme/tree-shakable';",
      );
      expect(characters).toContain('resources: [BaseCharacters],');
      expect(characters).toContain(
        'const runTests = (client: PartialAcme<{ characters: BaseCharacters }>) => {',
      );
      expect(characters).toContain("describe('resource characters', () => runTests(client));");
      expect(characters).toContain(
        "describe('resource characters (tree shakable, base)', () => runTests(partialClient));",
      );
      expect(logo).toContain(
        'const runTests = (client: PartialAcme<{ teams: { logo: BaseLogo } }>) => {',
      );
      expect(readWritten(files, 'tests/api-resources/top-level.test.ts')).not.toContain(
        'createClient',
      );
    });

    it('compiles, tests included, and createClient returns the resources it was given', async () => {
      const files = await writeSdk(treeShakingConfig);
      const usage: IOutputFile = {
        path: 'tests/tree-shakable-usage.test.ts',
        content: `import { BaseCharacters } from 'acme/resources/characters';
import { BaseLogo } from 'acme/resources/teams/logo';
import { BaseTeams, Teams } from 'acme/resources/teams/teams';
import { createClient } from 'acme/tree-shakable';

const options = { baseURL: 'http://127.0.0.1:4010' };

test('a client built with base resources has them and no others', () => {
  const client = createClient({ ...options, resources: [BaseCharacters, BaseLogo, BaseTeams] });
  const characters: BaseCharacters = client.characters;
  const logo: BaseLogo = client.teams.logo;
  expect(characters).toBeInstanceOf(BaseCharacters);
  expect(logo).toBeInstanceOf(BaseLogo);
  expect(client.teams).toBeInstanceOf(BaseTeams);
  expect(client.teams.logo).toBe(logo);
  // @ts-expect-error the client was built without a resource of that name
  expect(client.nothing).toBeUndefined();
});

test('the full teams class brings its sub-resource', () => {
  const client = createClient({ ...options, resources: [Teams] });
  expect(client.teams.logo).toBeDefined();
});

test('a resource given twice is refused', () => {
  expect(() => createClient({ ...options, resources: [BaseCharacters, BaseCharacters] })).toThrow(
    'Resource at characters already exists!',
  );
});
`,
      };

      expect(compileStrictly([...files, usage], temporaryDirectory, 'acme')).toEqual({
        status: 0,
        output: '',
      });
    });

    it('refuses a declared model named like a resource base class', async () => {
      const config = buildConfig(', options: { enable_treeshaking: true }').replace(
        '    description: Operations related to characters\n',
        '    description: Operations related to characters\n    models: { base_characters: Character }\n',
      );

      expect(
        typeScriptWriter
          .findUnwritableShapes(await buildTreeShakingModel(config))
          .map(({ kind, description }) => [kind, description]),
      ).toEqual([
        [
          UnwritableShapeKind.clientMemberCollision,
          'model BaseCharacters: BaseCharacters is the base class `enable_treeshaking` writes for another resource',
        ],
      ]);
    });

    it('refuses a resource named like another resource base class', async () => {
      const config = buildConfig(
        ', options: { enable_treeshaking: true }',
        `  base_characters:
    methods:
      retrieve: get /other
`,
      );
      const model = await buildTreeShakingModel(config);

      expect(
        typeScriptWriter
          .findUnwritableShapes(model)
          .map(({ kind, description }) => [kind, description]),
      ).toEqual([
        [
          UnwritableShapeKind.clientMemberCollision,
          'resource base_characters: BaseCharacters is the base class `enable_treeshaking` writes for another resource',
        ],
      ]);
    });
  });
});
