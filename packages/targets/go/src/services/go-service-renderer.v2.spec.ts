import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The Go tests written beside the SDKs under test: support files, never shipped. */
const goTestsDirectory = fileURLToPath(new URL('../../test/go-tests/', import.meta.url));
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const toolchain = new ToolchainService(new EnvService());

/** The header parameter every notes method takes: an optional list of a declared open enum. */
const featureHeader =
  "        - { name: x-feature, in: header, description: The features to turn on., schema: { type: array, items: { $ref: '#/components/schemas/Feature' } } }";

/** A header parameter holding an optional list of a declared closed enum: refused (no pin). */
const modeHeader =
  "        - { name: x-mode, in: header, schema: { type: array, items: { $ref: '#/components/schemas/Mode' } } }";

/** A declared closed enum, `Mode`, that a refusal test declares in the spec and the config. */
const modeSchema = '    Mode:\n      type: string\n      enum: [fast, slow]\n';

/** The response every notes method returns. */
const noteResponse = [
  '      responses:',
  "        '200':",
  '          description: The note.',
  '          content:',
  '            application/json:',
  "              schema: { $ref: '#/components/schemas/Note' }",
].join('\n');

/**
 * A GET path with no parameters that returns a note.
 *
 * @param path - the path.
 * @param operationId - its operation's ID.
 * @returns the path's spec lines, ending in a newline.
 */
const extraPath = (path: string, operationId: string): string =>
  `  ${path}:\n    get:\n      operationId: ${operationId}\n${noteResponse}\n`;

/**
 * A spec of every v2 service shape tasks 450 and 450-E write: a header, a list of an open enum,
 * beside a JSON body, beside the query string and beside a multipart body, and alone on a GET, a
 * DELETE and a POST; the JSON body also holds a list of an inline enum and a required open enum
 * field, which the note response holds too.
 */
const notesSpec = `openapi: 3.0.3
info: { title: Notes API, version: 1.0.0 }
paths:
  /notes:
    post:
      operationId: createNote
      parameters:
${featureHeader}
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [title, feature]
              properties:
                title: { type: string }
                feature: { $ref: '#/components/schemas/Feature' }
                labels: { type: array, items: { type: string, enum: [red, blue] } }
${noteResponse}
    get:
      operationId: searchNotes
      parameters:
        - { name: limit, in: query, schema: { type: integer } }
${featureHeader}
${noteResponse}
  /notes/{note_id}:
    get:
      operationId: getNote
      parameters:
        - { name: note_id, in: path, required: true, schema: { type: string } }
${featureHeader}
${noteResponse}
    delete:
      operationId: deleteNote
      parameters:
        - { name: note_id, in: path, required: true, schema: { type: string } }
${featureHeader}
${noteResponse}
  /notes/{note_id}/archive:
    post:
      operationId: archiveNote
      parameters:
        - { name: note_id, in: path, required: true, schema: { type: string } }
${featureHeader}
${noteResponse}
  /notes/upload:
    post:
      operationId: uploadNote
      parameters:
${featureHeader}
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [file]
              properties:
                file: { type: string, format: binary }
${noteResponse}
components:
  schemas:
    Note:
      type: object
      required: [id, feature]
      properties:
        id: { type: string }
        feature: { $ref: '#/components/schemas/Feature' }
    Feature:
      description: A feature.
      anyOf:
        - { type: string }
        - { type: string, enum: [alpha, beta], x-stainless-nominal: false }
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security:
  - BearerAuth: []
`;

/** The notes spec's config: one resource with every method. */
const notesConfig = `organization: { name: noteco }
environments:
  production: https://api.notes.invalid
client_settings:
  opts:
    api_key: { type: string, read_env: NOTECO_API_KEY, auth: { security_scheme: BearerAuth } }
resources:
  notes:
    models:
      note: Note
      feature: Feature
    methods:
      create: post /notes
      search: get /notes
      retrieve: get /notes/{note_id}
      delete: delete /notes/{note_id}
      archive: post /notes/{note_id}/archive
      upload: post /notes/upload
targets:
  go: { package_name: noteco, options: { go_module_path_override: example.invalid/noteco-go, enable_v2: true } }
`;

/**
 * Builds the model of an inline spec and config.
 *
 * @param root - a scratch directory.
 * @param specYaml - the spec.
 * @param configYaml - the config.
 * @returns the model.
 */
async function buildInlineModel(
  root: string,
  specYaml: string,
  configYaml: string,
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(root, 'fixture-'));
  writeFileSync(join(directory, 'openapi.yml'), specYaml);
  writeFileSync(join(directory, 'stainless.yml'), configYaml);
  return buildFixtureModel(directory, ['go']);
}

/**
 * Writes files under a directory.
 *
 * @param directory - the SDK's root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('the v2 services (M5b task 450)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-v2-services-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** The shapes `inspect` reports for the notes spec and config, each edited. */
  async function inspectNotes(
    editSpec: (spec: string) => string,
    editConfig: (config: string) => string = (config) => config,
  ): Promise<string[]> {
    const model = await buildInlineModel(root, editSpec(notesSpec), editConfig(notesConfig));
    return goWriter.inspect(model).shapes.map(({ description }) => description);
  }

  it(
    'writes header params as snapshotted; the SDK builds and sends each header item once',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildInlineModel(root, notesSpec, notesConfig);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'notes-v2');
      writeTree(directory, files);
      writeFileSync(
        join(directory, 'notes_test.go'),
        readFileSync(join(goTestsDirectory, 'notes_test.go'), 'utf8'),
      );

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(files.find((file) => file.path === 'note.go')?.content).toMatchSnapshot('note.go');
      expect(await goWriter.write(model, context)).toEqual(files);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );

  it('writes an open enum as an alias and its constants, as A does; a deprecated constant keeps its comment', async () => {
    const tierSchema = [
      '    Tier:',
      '      description: The tier.',
      '      anyOf:',
      '        - { type: string }',
      '        - { const: free, x-stainless-nominal: false }',
      '        - { const: pro, x-stainless-nominal: false }',
      '        - { const: legacy, x-stainless-nominal: false, deprecated: true, x-stainless-deprecation-message: Retired on 1 January. Please migrate to pro. }',
      '',
    ].join('\n');
    const model = await buildInlineModel(
      root,
      notesSpec.replace('    Note:\n', `${tierSchema}    Note:\n`),
      notesConfig.replace(
        '      feature: Feature\n',
        '      feature: Feature\n      tier: { openapi_uri: Tier, force_generation: true }\n',
      ),
    );
    const files = await goWriter.write(model, context);
    const directory = join(root, 'open-enums-v2');
    writeTree(directory, files);
    const noteFile = files.find((file) => file.path === 'note.go')?.content;

    expect(goWriter.inspect(model).shapes).toEqual([]);
    expect(noteFile).toContain(
      [
        '// A feature.',
        'type Feature = string',
        '',
        'const (',
        '\tFeatureAlpha Feature = "alpha"',
        '\tFeatureBeta  Feature = "beta"',
        ')',
      ].join('\n'),
    );
    expect(noteFile).toContain(
      [
        '// The tier.',
        'type Tier = string',
        '',
        'const (',
        '\tTierFree Tier = "free"',
        '\tTierPro  Tier = "pro"',
        '\t// Deprecated: Retired on 1 January. Please migrate to pro.',
        '\tTierLegacy Tier = "legacy"',
        ')',
      ].join('\n'),
    );
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
  });

  it.each([
    {
      reason: 'a oneOf, not an anyOf',
      variants: ['oneOf', '- { type: string }', '- { type: string, enum: [a, b] }'],
    },
    {
      reason: 'a nominal enum',
      variants: [
        'anyOf',
        '- { type: string }',
        '- { type: string, enum: [a, b], x-stainless-nominal: true }',
      ],
    },
    {
      reason: 'an integer variant',
      variants: ['anyOf', '- { type: integer }', '- { type: string, enum: [a] }'],
    },
    {
      reason: 'a deprecated constant with no message',
      variants: [
        'anyOf',
        '- { type: string }',
        '- { const: a, x-stainless-nominal: false }',
        '- { const: b, x-stainless-nominal: false, deprecated: true }',
      ],
    },
    {
      reason: 'a deprecated enum member',
      variants: [
        'anyOf',
        '- { type: string }',
        '- { type: string, enum: [a, b], x-stainless-enum-deprecations: [gone, false] }',
      ],
    },
  ])('refuses an open enum that is $reason', async ({ variants: [keyword, ...members] }) => {
    const shapes = await inspectNotes((spec) =>
      spec.replace(
        / {4}Feature:\n[\s\S]*?(?= {2}securitySchemes:)/,
        `    Feature:\n      ${keyword}:\n${members.map((member) => `        ${member}`).join('\n')}\n`,
      ),
    );

    expect(shapes).toContain(
      'model Feature: not a plain object, a string enum, an open enum or a discriminated union of object models used only in responses',
    );
  });

  it('refuses a list of a declared closed enum in a header and a JSON body, naming the shape', async () => {
    const reason =
      'a list of a declared closed enum (no pin in A@80df704 or H@8dd4897; the census found 0 of 116 closed enums as list elements)';
    const shapes = await inspectNotes(
      (spec) =>
        spec
          .replace(
            '                labels: {',
            "                modes: { type: array, items: { $ref: '#/components/schemas/Mode' } }\n                labels: {",
          )
          .replace(
            `      operationId: createNote\n      parameters:\n${featureHeader}\n`,
            `      operationId: createNote\n      parameters:\n${modeHeader}\n`,
          )
          .replace('    Note:\n', `${modeSchema}    Note:\n`),
      (config) =>
        config.replace('      feature: Feature\n', '      feature: Feature\n      mode: Mode\n'),
    );

    expect(shapes).toEqual([
      `method notes.create: body parameter modes, ${reason}`,
      `method notes.create: header parameter x-mode, ${reason}`,
    ]);
  });

  it('refuses an optional field of an open enum, in a response and in a JSON body', async () => {
    const shapes = await inspectNotes((spec) =>
      spec
        .replace('required: [title, feature]', 'required: [title]')
        .replace('required: [id, feature]', 'required: [id]'),
    );

    expect(shapes).toEqual([
      'method notes.create: body parameter feature',
      'model Note: property feature',
    ]);
  });

  it('refuses a required but nullable field of an open enum, in a response and in a JSON body', async () => {
    const shapes = await inspectNotes((spec) =>
      spec.replaceAll(
        "feature: { $ref: '#/components/schemas/Feature' }",
        "feature: { nullable: true, allOf: [{ $ref: '#/components/schemas/Feature' }] }",
      ),
    );

    expect(shapes).toEqual([
      'method notes.create: body parameter feature',
      'model Note: property feature',
    ]);
  });

  it('refuses a field of an open enum in a query and in a multipart body', async () => {
    const shapes = await inspectNotes((spec) =>
      spec
        .replace(
          '        - { name: limit, in: query, schema: { type: integer } }',
          "        - { name: feature, in: query, schema: { $ref: '#/components/schemas/Feature' } }",
        )
        .replace(
          '                file: { type: string, format: binary }',
          "                file: { type: string, format: binary }\n                feature: { $ref: '#/components/schemas/Feature' }",
        ),
    );

    expect(shapes).toEqual([
      'method notes.search: query parameter feature',
      'method notes.upload: body parameter feature',
    ]);
  });

  it('refuses a list of an open enum in a JSON body: no pin shows one, naming the shape', async () => {
    const shapes = await inspectNotes((spec) =>
      spec.replace(
        '                labels: {',
        "                features: { type: array, items: { $ref: '#/components/schemas/Feature' } }\n                labels: {",
      ),
    );

    expect(shapes).toEqual([
      'method notes.create: body parameter features, a list of an open enum in a JSON body (no pin in A@80df704 or H@8dd4897: A lists one only as a header, `Betas []AnthropicBeta`, A:betafile.go:217@80df704)',
    ]);
  });

  it('refuses each header shape no pin shows, naming it', async () => {
    const shapes = await inspectNotes(
      (spec) =>
        spec
          .replace(
            '        - { name: limit, in: query, schema: { type: integer } }',
            [
              '        - { name: limit, in: query, schema: { type: integer } }',
              '        - { name: x-trace-id, in: header, schema: { type: string } }',
              '        - { name: x-tags, in: header, schema: { type: array, items: { type: string } } }',
              "        - { name: x-must, in: header, required: true, schema: { type: array, items: { $ref: '#/components/schemas/Feature' } } }",
            ].join('\n'),
          )
          .replace(
            '              required: [title, feature]',
            '              required: [title, feature, type]',
          )
          .replace(
            '                title: { type: string }',
            '                title: { type: string }\n                type: { type: string, enum: [note], x-stainless-const: true }',
          )
          .replace(
            '  /notes/upload:\n',
            `  /notes/{note_id}/pin:\n    put:\n      operationId: pinNote\n      parameters:\n        - { name: note_id, in: path, required: true, schema: { type: string } }\n${featureHeader}\n${noteResponse}\n  /notes/upload:\n`,
          ),
      (config) =>
        config.replace(
          '      upload: post /notes/upload\n',
          '      upload: post /notes/upload\n      pin: put /notes/{note_id}/pin\n',
        ),
    );

    expect(shapes).toEqual([
      'method notes.create: header parameter x-feature beside a constant (no pin shows one)',
      'method notes.pin: header parameter x-feature alone on a put method (no pin shows one)',
      'method notes.search: header parameter x-must',
      'method notes.search: header parameter x-tags',
      'method notes.search: header parameter x-feature, a second header (no pin shows two)',
      'method notes.search: header parameter x-trace-id, a second header (no pin shows two)',
    ]);
  });

  it.each([
    { resource: 'get', name: 'Get', source: 'the runtime' },
    { resource: 'execute', name: 'Execute', source: 'the runtime' },
    { resource: 'patch', name: 'Patch', source: 'the runtime' },
    { resource: 'options', name: 'Options', source: 'the client' },
  ])(
    "refuses a resource $resource whose client field clashes with Client's $name",
    async ({ resource, name, source }) => {
      const shapes = await inspectNotes(
        (spec) => spec.replace('components:\n', `${extraPath('/extra', 'listExtra')}components:\n`),
        (config) =>
          config.replace(
            'targets:\n',
            `  ${resource}:\n    methods:\n      list: get /extra\ntargets:\n`,
          ),
      );

      expect(shapes).toEqual([
        `the name ${name} in type Client, declared by ${source} and resource ${resource}`,
      ]);
    },
  );

  it("refuses a method options that clashes with its service's Options field", async () => {
    const shapes = await inspectNotes(
      (spec) =>
        spec.replace('components:\n', `${extraPath('/notes/options', 'noteOptions')}components:\n`),
      (config) =>
        config.replace(
          '      upload: post /notes/upload\n',
          '      upload: post /notes/upload\n      options: get /notes/options\n',
        ),
    );

    expect(shapes).toEqual([
      'the name Options in type NoteService, declared by resource notes and method notes.options',
    ]);
  });
});
