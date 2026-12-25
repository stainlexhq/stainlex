import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';
import { requireShape } from './unwritable-shape.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-carried-extensions-'));

/** The extensions each part of the spec carries; every part is empty in the plain spec. */
interface ISpecExtensions {
  /** Lines added to the `BearerAuth` scheme, indented six spaces. */
  scheme?: string;
  /** Lines added to the `Widget` schema, indented six spaces. */
  widget?: string;
  /** Lines added to the `Widget.id` property, indented ten spaces. */
  widgetId?: string;
  /** Lines added to the `get /widgets` operation, indented six spaces. */
  listOperation?: string;
  /** Lines added to its `page_size` parameter, indented ten spaces. */
  pageSize?: string;
  /** Keys added to the `page_size` schema's flow mapping, each starting `, `. */
  pageSizeSchema?: string;
  /** Lines added to the `post /widgets` JSON media type, indented ten spaces. */
  jsonMediaType?: string;
  /** Lines added to its multipart media type, indented twelve spaces. */
  multipartMediaType?: string;
  /** Lines added to the `Widget.kind` enum property, indented ten spaces. */
  widgetKind?: string;
  /** Lines added to the `Widget.tags` array property, indented ten spaces. */
  widgetTags?: string;
  /** Lines added to the `Widget.shape` union property, indented ten spaces. */
  widgetShape?: string;
  /** More `Widget` properties, after `shape`, indented eight spaces. */
  widgetProperties?: string;
  /** Lines added to the `Gadget` schema, a declared model no method uses, indented six spaces. */
  gadget?: string;
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Writes the spec, a widget model with a list and a create method, carrying the extensions given.
 *
 * @param extensions - the extensions each part carries.
 * @returns the spec text.
 */
function widgetSpec(extensions: ISpecExtensions = {}): string {
  return `openapi: 3.0.3
info: { title: Widgets, version: 1.0.0 }
components:
  securitySchemes:
    BearerAuth:
      type: http
      scheme: bearer
${extensions.scheme ?? ''}  schemas:
    Widget:
      type: object
${extensions.widget ?? ''}      properties:
        id:
          type: string
${extensions.widgetId ?? ''}        kind:
          type: string
          enum: [a, b]
${extensions.widgetKind ?? ''}        tags:
          type: array
          items: { type: string }
${extensions.widgetTags ?? ''}        shape:
          anyOf: [{ type: string }, { type: integer }]
${extensions.widgetShape ?? ''}${extensions.widgetProperties ?? ''}    Gadget:
      type: object
${extensions.gadget ?? ''}      properties:
        id: { type: string }
paths:
  /widgets:
    get:
${extensions.listOperation ?? ''}      parameters:
        - name: page_size
          in: query
${extensions.pageSize ?? ''}          schema: { type: integer${extensions.pageSizeSchema ?? ''} }
      responses:
        '200':
          description: The widget.
          content: { application/json: { schema: { $ref: '#/components/schemas/Widget' } } }
    post:
      requestBody:
        content:
          application/json:
${extensions.jsonMediaType ?? ''}            schema: { type: object, properties: { name: { type: string } } }
          multipart/form-data:
${extensions.multipartMediaType ?? ''}            schema: { type: object, properties: { name: { type: string } } }
      responses: { '204': { description: Created. } }
`;
}

/**
 * Builds a spec's SDK model through the real pipeline.
 *
 * @param specYaml - the spec.
 * @param configLines - top-level lines appended to the config, ending in a newline; none by default.
 * @returns the SDK model.
 */
async function buildModel(specYaml: string, configLines = ''): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, specYaml);
  writeFileSync(
    configPath,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      'client_settings:',
      '  opts:',
      '    token: { type: string, auth: { security_scheme: BearerAuth } }',
      'targets:',
      '  typescript: { package_name: acme }',
      'resources:',
      '  widgets:',
      '    models: { widget: Widget, gadget: Gadget }',
      '    methods:',
      '      list: get /widgets',
      '      create: post /widgets',
      configLines,
    ].join('\n'),
  );
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the widget spec did not load');
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
}

/**
 * Writes a spec's SDK as TypeScript.
 *
 * @param extensions - the extensions the spec carries.
 * @returns the files written.
 */
async function writeWidgets(extensions: ISpecExtensions): Promise<readonly IOutputFile[]> {
  return typeScriptWriter.write(await buildModel(widgetSpec(extensions)), context);
}

describe('carried extensions in TypeScript (F8, D31)', () => {
  it('the Go, Terraform, pagination, snippet, example, media-type and CLI fields change no TypeScript output', async () => {
    const plain = await writeWidgets({});
    const carrying = await writeWidgets({
      widget: [
        '      x-stainless-go-rename-response-model: true',
        '      x-stainless-naming: { go: { type_name: GoWidget } }',
        '',
      ].join('\n'),
      widgetId: [
        '          x-stainless-terraform-configurability: computed',
        '          x-stainless-terraform-always-send: true',
        '          x-stainless-pagination-property: { purpose: next_cursor_field }',
        '',
      ].join('\n'),
      listOperation: [
        '      x-stainless-snippets: { python: client.widgets.list() }',
        '      x-stainless-examples: { title: List, request: { python: client.widgets.list() } }',
        '',
      ].join('\n'),
      pageSize: '          x-stainless-useDefault: true\n',
      multipartMediaType: '            x-stainless-only: [python]\n',
      widgetKind: '          x-stainless-nominal: true\n',
      widgetTags: [
        '          x-stainless-collection-type: set',
        '          x-stainless-cli-data-alias: [labels]',
        '',
      ].join('\n'),
    });

    expect(carrying).toEqual(plain);
  });

  it('x-stainless-naming go on an inline union is carried and changes no TypeScript', async () => {
    const plain = await writeWidgets({});
    const model = await buildModel(
      widgetSpec({ widgetShape: '          x-stainless-naming: { go: { type_name: GoShape } }\n' }),
    );
    const shape = model.models
      .find(({ name }) => name === 'Widget')
      ?.properties.find(({ wireName }) => wireName === 'shape');

    expect(shape?.type).toMatchObject({
      kind: 'union',
      namingOverrides: [{ target: 'go', category: 'type_name', name: 'GoShape' }],
    });
    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(await typeScriptWriter.write(model, context)).toEqual(plain);
  });

  it('the array suffix names an item its singular plus Item: Request.RequestItem, and the SDK compiles', async () => {
    const model = await buildModel(
      widgetSpec({
        widgetProperties: [
          '        request:',
          '          type: object',
          '          properties:',
          '            requests:',
          '              type: array',
          '              items:',
          '                type: object',
          '                x-stainless-typescript-use-array-suffix: true',
          '                properties: { url: { type: string } }',
          '',
        ].join('\n'),
      }),
    );
    const files = await typeScriptWriter.write(model, context);
    const widgets = files.find(({ path }) => path === 'src/resources/widgets.ts')?.content ?? '';

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(widgets).toContain('requests?: Array<Widget.Request.RequestItem>;');
    expect(widgets).toMatch(
      /export namespace Request \{\s+export interface RequestItem \{\s+url\?: string;/,
    );
    expect(compileStrictly(files, temporaryDirectory)).toEqual({ status: 0, output: '' });
  });

  it.each([
    ['widget', '', 'Widget'],
    ['api', '', 'API'],
    ['api_widget', '', 'APIWidget'],
    ['acme', 'custom_casings:\n  acme: { pascal: ACME }\n', 'ACME'],
  ])(
    'a typescript type_name %s is cased as every name is, custom_casings and initialisms included (M76)',
    async (typeName, configLines, expected) => {
      const model = await buildModel(
        widgetSpec({
          widget: `      x-stainless-naming: { typescript: { type_name: ${typeName} } }\n`,
        }),
        configLines,
      );
      const files = await typeScriptWriter.write(model, context);

      expect(files.find(({ path }) => path === 'src/resources/widgets.ts')?.content).toContain(
        `export interface ${expected} {`,
      );
    },
  );

  it('lists nothing on a model TypeScript does not write', async () => {
    const plain = await writeWidgets({});
    const excluded = await writeWidgets({
      gadget: [
        '      x-stainless-skip: [typescript]',
        '      x-stainless-typescript-use-array-suffix: true',
        '      x-stainless-naming: { node: { type_name: Gizmo } }',
        '',
      ].join('\n'),
    });

    expect(excluded.map(({ path }) => path)).toEqual(plain.map(({ path }) => path));
    expect(excluded.find(({ path }) => path === 'src/resources/widgets.ts')?.content).not.toContain(
      'Gadget',
    );
  });

  it.each([
    [
      'every media type kept from TypeScript (MB-5)',
      {
        jsonMediaType: '            x-stainless-only: [python]\n',
        multipartMediaType: '            x-stainless-only: [python]\n',
      },
      UnwritableShapeKind.excludedMediaType,
      'F15 (phase 2)',
    ],
    [
      'a TypeScript naming override on an inline schema',
      { widgetKind: '          x-stainless-naming: { typescript: { type_name: Kind } }\n' },
      UnwritableShapeKind.namingOverride,
      'F7 (phase 2)',
    ],
    [
      "a TypeScript type_name that renames a model to another model's name",
      { widget: '      x-stainless-naming: { node: { type_name: Gadget } }\n' },
      UnwritableShapeKind.namingOverride,
      'F7 (phase 2)',
    ],
    [
      'a TypeScript naming override of a model in another category',
      { widget: '      x-stainless-naming: { typescript: { property_name: Thing } }\n' },
      UnwritableShapeKind.namingOverride,
      'F7 (phase 2)',
    ],
  ])('lists %s until its owner lands', async (_label, extensions: ISpecExtensions, kind, owner) => {
    const model = await buildModel(widgetSpec(extensions));

    expect(requireShape(typeScriptWriter.findUnwritableShapes(model), kind).owner).toBe(owner);
  });

  it('writes the multipart body MB-5 chooses when x-stainless-only keeps JSON from TypeScript (F15, M2b task 69)', async () => {
    const model = await buildModel(
      widgetSpec({ jsonMediaType: '            x-stainless-only: [python]\n' }),
    );
    const files = await typeScriptWriter.write(model, context);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(files.find(({ path }) => path === 'src/resources/widgets.ts')?.content).toContain(
      'multipartFormRequestOptions(',
    );
  });

  it('writes a multipart upload with file fields as Uploadable, a nullable list of files included (F15, M2b task 69)', async () => {
    const [beforeMultipart = '', multipart = ''] = widgetSpec({
      jsonMediaType: '            x-stainless-only: [python]\n',
    }).split('multipart/form-data:');
    const fileSchema = [
      '{ type: object, required: [file], properties: {',
      'file: { type: string, format: binary },',
      'files: { anyOf: [{ type: array, items: { type: string, format: binary } }, { type: "null" }] } } }',
    ].join(' ');
    const model = await buildModel(
      `${beforeMultipart}multipart/form-data:${multipart.replace(
        '{ type: object, properties: { name: { type: string } } }',
        fileSchema,
      )}`,
    );
    const files = await typeScriptWriter.write(model, context);
    const resource = files.find(({ path }) => path === 'src/resources/widgets.ts')?.content ?? '';

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(resource).toContain('file: Uploadable;');
    expect(resource).toContain('files?: Array<Uploadable> | null;');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('inspects a multipart method in full now that its body is written: the skip ended with the refusal (M2b task 69)', async () => {
    const [beforeMultipart = '', multipart = ''] = widgetSpec({
      jsonMediaType: '            x-stainless-only: [python]\n',
    }).split('multipart/form-data:');
    const model = await buildModel(
      `${beforeMultipart}multipart/form-data:${multipart.replace(
        '{ type: object, properties: { name: { type: string } } }',
        '{ type: object, properties: { kind: { type: string, enum: [a, b], x-stainless-naming: { typescript: { type_name: Kind } } } } }',
      )}`,
    );

    expect(
      requireShape(typeScriptWriter.findUnwritableShapes(model), UnwritableShapeKind.namingOverride)
        .owner,
    ).toBe('F7 (phase 2)');
  });
});
