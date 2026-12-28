import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import {
  findWidgetProperty,
  referencedExtensionsConfigPath,
  referencedExtensionsSpecPath,
} from './referenced-extensions.spec-support.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-deprecation-'));

/** The deprecations each part of the spec carries; every part is plain in the plain spec. */
interface ISpecDeprecations {
  /** Lines added to the `Widget` schema, indented six spaces. */
  widget?: string;
  /** Lines added to the `Gadget` schema, which `Widget.gadget` references, indented six spaces. */
  gadget?: string;
  /** Lines added to the `Widget.temperature` property, indented ten spaces. */
  temperature?: string;
  /** Lines added to the `Widget.shape` retired union variant, indented twelve spaces. */
  retiredVariant?: string;
  /** Lines added to the `get /widgets` operation, indented six spaces. */
  listOperation?: string;
  /** Lines added to the request body's `temperature` property, indented twelve spaces. */
  bodyTemperature?: string;
  /** The `widget` model entry of the config; the bare schema name by default. */
  widgetEntry?: string;
  /** The `list` method entry of the config; its shorthand by default. */
  listMethod?: string;
}

/** One build: the SDK model, what the writer wrote and every finding. */
interface IBuild {
  model: ISdkModel;
  files: readonly IOutputFile[];
  diagnostics: readonly IDiagnostic[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Writes the spec: a widget model with a `temperature` property, a union property with a retired
 * variant, a list method and a create method whose body has its own `temperature`.
 *
 * @param deprecations - the deprecations each part carries.
 * @returns the spec text.
 */
function widgetSpec(deprecations: ISpecDeprecations): string {
  return `openapi: 3.0.3
info: { title: Widgets, version: 1.0.0 }
components:
  securitySchemes:
    BearerAuth:
      type: http
      scheme: bearer
  schemas:
    Widget:
      type: object
${deprecations.widget ?? ''}      properties:
        id:
          type: string
        gadget:
          $ref: '#/components/schemas/Gadget'
        temperature:
          type: number
${deprecations.temperature ?? ''}        shape:
          anyOf:
            - { type: string }
            - type: string
              enum: [retired]
${deprecations.retiredVariant ?? ''}    Gadget:
      type: object
${deprecations.gadget ?? ''}      properties:
        id:
          type: string
paths:
  /widgets:
    get:
${deprecations.listOperation ?? ''}      responses:
        '200':
          description: The widget.
          content: { application/json: { schema: { $ref: '#/components/schemas/Widget' } } }
    post:
      requestBody:
        content:
          application/json:
            schema:
              type: object
              properties:
                temperature:
                  type: number
${deprecations.bodyTemperature ?? ''}      responses:
        '200':
          description: The widget.
          content: { application/json: { schema: { $ref: '#/components/schemas/Widget' } } }
`;
}

/**
 * Builds a spec through the real pipeline and writes its TypeScript SDK.
 *
 * @param deprecations - the deprecations the spec and the config carry.
 * @returns the SDK model, the files written and every finding.
 */
async function buildWidgets(deprecations: ISpecDeprecations = {}): Promise<IBuild> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, widgetSpec(deprecations));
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
      `    models: { widget: ${deprecations.widgetEntry ?? 'Widget'}, gadget: Gadget }`,
      '    methods:',
      `      list: ${deprecations.listMethod ?? 'get /widgets'}`,
      '      create: post /widgets',
      '',
    ].join('\n'),
  );
  return buildFromFiles(specPath, configPath);
}

/**
 * Builds the referenced-extensions fixture (M2a task 9) through the real pipeline and writes its
 * TypeScript SDK.
 *
 * @returns the SDK model, the files written and every finding.
 */
async function buildReferencedExtensions(): Promise<IBuild> {
  return buildFromFiles(referencedExtensionsSpecPath, referencedExtensionsConfigPath);
}

/**
 * Builds a spec and a config on disk through the real pipeline and writes the TypeScript SDK.
 *
 * @param specPath - the spec's path.
 * @param configPath - the config's path.
 * @returns the SDK model, the files written and every finding.
 */
async function buildFromFiles(specPath: string, configPath: string): Promise<IBuild> {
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
    throw new Error(`the spec ${specPath} did not load`);
  }
  const model = sdkModelBuilderService.build(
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
  return {
    model,
    files: await typeScriptWriter.write(model, context),
    diagnostics: collector.list(),
  };
}

/** Reads one written file. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  return files.find((file) => file.path === path)?.content ?? '';
}

/** Lists the codes of the findings, as a set to compare. */
function codesOf(diagnostics: readonly IDiagnostic[]): string[] {
  return diagnostics.map(({ code }) => code);
}

const widgetsPath = 'src/resources/widgets.ts';

describe('deprecation on every placement (F6, F7, F8)', () => {
  it('writes the typescript message of a per-language model map on the interface, and the SDK compiles', async () => {
    const { files, model, diagnostics } = await buildWidgets({
      widgetEntry:
        "{ openapi_uri: '#/components/schemas/Widget', deprecated: { default: old, typescript: use v2 } }",
    });

    expect(contentOf(files, widgetsPath)).toContain(
      '/**\n * @deprecated use v2\n */\nexport interface Widget {',
    );
    expect(model.models.find(({ name }) => name === 'Widget')?.deprecation).toEqual({
      defaultMessage: 'old',
      byTarget: [{ target: 'typescript', message: 'use v2' }],
    });
    expect(codesOf(diagnostics)).not.toContain('Config/NotYetHonoured');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('a per-language map without typescript or default writes no tag, and says so in the SDK model', async () => {
    const { files, model, diagnostics } = await buildWidgets({
      widgetEntry:
        "{ openapi_uri: '#/components/schemas/Widget', deprecated: { go: use the v2 package } }",
    });

    expect(model.models.find(({ name }) => name === 'Widget')?.deprecation).toEqual({
      defaultMessage: null,
      byTarget: [{ target: 'go', message: 'use the v2 package' }],
    });
    expect(contentOf(files, widgetsPath)).toContain('export interface Widget {');
    expect(contentOf(files, widgetsPath)).not.toContain('@deprecated');
    expect(codesOf(diagnostics)).not.toContain('Config/NotYetHonoured');
  });

  it('x-stainless-deprecation-message on temperature writes @deprecated on the property and on the params property, and the SDK compiles', async () => {
    const { files, model, diagnostics } = await buildWidgets({
      temperature:
        '          deprecated: true\n          x-stainless-deprecation-message: Use effort instead.\n',
      bodyTemperature:
        '                  deprecated: true\n                  x-stainless-deprecation-message: Not supported.\n',
    });
    const widgets = contentOf(files, widgetsPath);

    expect(
      model.models
        .find(({ name }) => name === 'Widget')
        ?.properties.find(({ wireName }) => wireName === 'temperature')?.deprecation,
    ).toEqual({ defaultMessage: 'Use effort instead.', byTarget: [] });
    expect(widgets).toContain(
      '  /**\n   * @deprecated Use effort instead.\n   */\n  temperature?: number;',
    );
    expect(widgets).toContain(
      '  /**\n   * @deprecated Not supported.\n   */\n  temperature?: number;',
    );
    expect(codesOf(diagnostics)).not.toContain('Config/NotYetHonoured');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('a deprecated property without a message writes a bare @deprecated', async () => {
    const { files } = await buildWidgets({ temperature: '          deprecated: true\n' });

    expect(contentOf(files, widgetsPath)).toContain(
      '  /**\n   * @deprecated\n   */\n  temperature?: number;',
    );
  });

  it('a deprecated anyOf variant is carried, changes no output and raises no NotYetHonoured', async () => {
    const plain = await buildWidgets();
    const { files, model, diagnostics } = await buildWidgets({
      retiredVariant:
        '              deprecated: true\n              x-stainless-deprecation-message: Retired in v2.\n',
    });
    const shape = model.models
      .find(({ name }) => name === 'Widget')
      ?.properties.find(({ wireName }) => wireName === 'shape')?.type;

    expect(shape).toMatchObject({
      kind: 'union',
      variants: [{ deprecation: null }, { deprecation: 'Retired in v2.' }],
    });
    expect(files).toEqual(plain.files);
    expect(codesOf(diagnostics)).not.toContain('Config/NotYetHonoured');
  });

  it('x-stainless-deprecation-message on an operation writes @deprecated on the method, the config winning', async () => {
    const operation =
      '      deprecated: true\n      x-stainless-deprecation-message: Use search instead.\n';
    const specOnly = await buildWidgets({ listOperation: operation });
    const configured = await buildWidgets({
      listOperation: operation,
      listMethod: '{ endpoint: get /widgets, deprecated: Use find instead. }',
    });

    expect(contentOf(specOnly.files, widgetsPath)).toContain(
      '  /**\n   * @deprecated Use search instead.\n   */\n  list(',
    );
    expect(codesOf(specOnly.diagnostics)).not.toContain('Config/NotYetHonoured');
    expect(contentOf(configured.files, widgetsPath)).toContain(
      '  /**\n   * @deprecated Use find instead.\n   */\n  list(',
    );
    expect(contentOf(configured.files, widgetsPath)).not.toContain('Use search instead.');
  });

  it('a model whose config deprecated wins still reports a message without deprecated: true on its schema', async () => {
    const { files, diagnostics } = await buildWidgets({
      widget: '      x-stainless-deprecation-message: Use Gadget.\n',
      widgetEntry: "{ openapi_uri: '#/components/schemas/Widget', deprecated: Use Gizmo. }",
    });

    expect(
      diagnostics
        .filter(({ code }) => code === 'Schema/DeprecationMessageWithoutDeprecation')
        .map(({ location }) => location.spec?.jsonPointer),
    ).toEqual(['/components/schemas/Widget/x-stainless-deprecation-message']);
    expect(contentOf(files, widgetsPath)).toContain('@deprecated Use Gizmo.');
    expect(contentOf(files, widgetsPath)).not.toContain('Use Gadget.');
  });

  it('a $ref property is not deprecated by the deprecated model it names', async () => {
    const { files, model } = await buildWidgets({
      gadget: '      deprecated: true\n      x-stainless-deprecation-message: Use Widget.\n',
    });

    expect(
      model.models
        .find(({ name }) => name === 'Widget')
        ?.properties.find(({ wireName }) => wireName === 'gadget')?.deprecation,
    ).toBeNull();
    expect(model.models.find(({ name }) => name === 'Gadget')?.deprecation).toEqual({
      defaultMessage: 'Use Widget.',
      byTarget: [],
    });
    expect(contentOf(files, widgetsPath)).toContain(
      '@deprecated Use Widget.\n */\nexport interface Gadget {',
    );
    expect(contentOf(files, widgetsPath)).toContain('  gadget?: Gadget;');
    expect(contentOf(files, widgetsPath)).not.toMatch(/@deprecated[^/]*\*\/\s+gadget\?/);
  });

  it.each([
    [
      'a property',
      { temperature: '          x-stainless-deprecation-message: Use effort.\n' },
      '/components/schemas/Widget/properties/temperature/x-stainless-deprecation-message',
    ],
    [
      'a union variant',
      { retiredVariant: '              x-stainless-deprecation-message: Retired.\n' },
      '/components/schemas/Widget/properties/shape/anyOf/1/x-stainless-deprecation-message',
    ],
    [
      'an operation',
      { listOperation: '      x-stainless-deprecation-message: Use search.\n' },
      '/paths/~1widgets/get/x-stainless-deprecation-message',
    ],
  ])(
    'a message on %s that is not deprecated is Schema/DeprecationMessageWithoutDeprecation and writes no tag',
    async (_label, deprecations: ISpecDeprecations, pointer) => {
      const { files, diagnostics } = await buildWidgets(deprecations);

      expect(
        diagnostics
          .filter(({ code }) => code === 'Schema/DeprecationMessageWithoutDeprecation')
          .map(({ location }) => location.spec?.jsonPointer),
      ).toEqual([pointer]);
      expect(contentOf(files, widgetsPath)).not.toContain('@deprecated');
    },
  );
});

describe('deprecation on referenced components (M2a task 9; F7, F8)', () => {
  it("a deprecated $ref'd component writes @deprecated <message> on the property; the property's own message wins", async () => {
    const { model, files, diagnostics } = await buildReferencedExtensions();
    const widgets = contentOf(files, widgetsPath);

    expect(findWidgetProperty(model, 'advertised')?.deprecation).toEqual({
      defaultMessage: 'Prefer the BGP prefixes API.',
      byTarget: [],
    });
    expect(widgets).toMatch(
      /@deprecated Prefer the BGP prefixes API\.\s+\*\/\s+advertised\?: boolean;/,
    );
    expect(findWidgetProperty(model, 'renamed')?.deprecation?.defaultMessage).toBe(
      'Use the new flag.',
    );
    expect(widgets).toMatch(/@deprecated Use the new flag\.\s+\*\/\s+renamed\?: boolean;/);
    expect(codesOf(diagnostics)).not.toContain('Config/NotYetHonoured');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it("a property whose schema is allOf [$ref DeprecatedFlag] carries the component's deprecation", async () => {
    const { model, files } = await buildReferencedExtensions();

    expect(findWidgetProperty(model, 'pending')?.deprecation?.defaultMessage).toBe(
      'This field always reports false.',
    );
    expect(contentOf(files, widgetsPath)).toMatch(
      /@deprecated This field always reports false\.\s+\*\/\s+pending\?: boolean;/,
    );
  });

  it('a union variant $ref to a deprecated component carries its deprecation and writes no tag on the member', async () => {
    const { model } = await buildReferencedExtensions();
    const action = findWidgetProperty(model, 'action')?.type;

    expect(action).toMatchObject({
      kind: 'union',
      variants: [{ deprecation: null }, { deprecation: 'Mirage is retired.' }],
    });
  });

  it("a query parameter's deprecated schema writes @deprecated <message> on the params property", async () => {
    const { files } = await buildReferencedExtensions();

    expect(contentOf(files, widgetsPath)).toContain(
      'export interface WidgetRetrieveParams {\n  /**\n   * @deprecated Use format.\n   */\n  mode?: string;\n\n  verbose?: boolean;\n}',
    );
  });
});
