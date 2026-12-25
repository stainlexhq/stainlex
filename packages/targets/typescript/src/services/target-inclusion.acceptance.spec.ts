import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue, type IDiagnostic } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import {
  createSdkModelModule,
  type IMethodModel,
  type IModelDefinition,
  type ISdkModel,
  type IUnionTypeReference,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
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
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-target-inclusion-'));

/** The target-inclusion extensions each part of the spec carries; every part is plain in the plain spec. */
interface ISpecInclusions {
  /** Lines added to the `Widget` schema, indented six spaces. */
  widget?: string;
  /** Lines added to the `Widget.internal_code` property, indented ten spaces. */
  internalCode?: string;
  /** Lines added to the `Gadget.hidden` property, indented ten spaces. */
  hidden?: string;
  /** Lines added to the request body's `secret` property, indented sixteen spaces. */
  secret?: string;
  /** Lines added to the `Widget.shape` first object variant, indented twelve spaces. */
  firstVariant?: string;
  /** Lines added to the `Widget.shape` second object variant, indented twelve spaces. */
  secondVariant?: string;
  /** The `widget` model entry of the config; the bare schema name by default. */
  widgetEntry?: string;
  /** The `list` method entry of the config; its shorthand by default. */
  listMethod?: string;
}

/** A union whose only variant TypeScript excludes: once the exclusion is applied it keeps none. */
const emptiedUnion: IUnionTypeReference = {
  kind: TypeReferenceKind.union,
  variants: [
    {
      name: 'Gone',
      type: {
        kind: TypeReferenceKind.primitive,
        primitive: PrimitiveKind.string,
        format: null,
        constraints: null,
        isNullable: false,
        isRecursionCut: false,
      },
      discriminatorValue: null,
      deprecation: null,
      reference: null,
      excludedTargets: ['typescript'],
      namingOverrides: [],
    },
  ],
  discriminatorProperty: null,
  isExclusive: false,
  isNullable: false,
  namingOverrides: [],
};

/**
 * Rewrites the widgets resource's methods and the `Widget` model of a built SDK model.
 *
 * @param model - the SDK model.
 * @param rewriteWidget - rewrites the `Widget` model.
 * @param rewriteMethod - rewrites each method of the widgets resource.
 * @returns the rewritten SDK model.
 */
function rewriteWidgets(
  model: ISdkModel,
  rewriteWidget: (widget: IModelDefinition) => IModelDefinition,
  rewriteMethod: (method: IMethodModel) => IMethodModel = (method) => method,
): ISdkModel {
  return {
    ...model,
    models: model.models.map((definition) =>
      definition.name === 'Widget' ? rewriteWidget(definition) : definition,
    ),
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map(rewriteMethod),
    })),
  };
}

/** A position holding an emptied union that nothing can be omitted from, and how to put it there. */
interface IEmptiedPosition {
  /** Rewrites the `Widget` model. */
  rewriteWidget: (widget: IModelDefinition) => IModelDefinition;
  /** Rewrites each method of the widgets resource. */
  rewriteMethod: (method: IMethodModel) => IMethodModel;
}

/** The positions an emptied union is refused in, as `[title, position]` rows for `it.each`. */
const emptiedPositions: ReadonlyArray<[string, IEmptiedPosition]> = [
  [
    'a response type',
    {
      rewriteWidget: (widget) => widget,
      rewriteMethod: (method) =>
        method.name === 'list' ? { ...method, responseType: emptiedUnion } : method,
    },
  ],
  [
    'additionalProperties',
    {
      rewriteWidget: (widget) => ({ ...widget, additionalProperties: emptiedUnion }),
      rewriteMethod: (method) => method,
    },
  ],
  [
    'an unmerged part',
    {
      rewriteWidget: (widget) => ({ ...widget, unmergedTypes: [emptiedUnion] }),
      rewriteMethod: (method) => method,
    },
  ],
  [
    'a declared model that is a union',
    {
      rewriteWidget: (widget) => ({ ...widget, nonObjectType: emptiedUnion }),
      rewriteMethod: (method) => method,
    },
  ],
];

/** One SDK model build, before anything is written. */
interface IModelBuild {
  model: ISdkModel;
  diagnostics: readonly IDiagnostic[];
}

/** One build: the SDK model, what the writer wrote and every finding. */
interface IBuild extends IModelBuild {
  files: readonly IOutputFile[];
}

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Writes the spec: a widget with an internal property and a union of two object variants, a gadget
 * with a hidden property, a list method and a create method whose body has a secret field.
 *
 * @param inclusions - the extensions each part carries.
 * @returns the spec text.
 */
function widgetSpec(inclusions: ISpecInclusions): string {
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
${inclusions.widget ?? ''}      properties:
        id:
          type: string
        internal_code:
          type: string
${inclusions.internalCode ?? ''}        shape:
          anyOf:
            - type: object
              properties:
                radius: { type: number }
${inclusions.firstVariant ?? ''}            - type: object
              properties:
                side: { type: number }
${inclusions.secondVariant ?? ''}    Gadget:
      type: object
      required: [id, hidden]
      properties:
        id:
          type: string
        hidden:
          type: string
${inclusions.hidden ?? ''}paths:
  /widgets:
    get:
      responses:
        '200':
          description: The widget.
          content: { application/json: { schema: { $ref: '#/components/schemas/Widget' } } }
    post:
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [name, secret, gadget]
              properties:
                name:
                  type: string
                secret:
                  type: string
${inclusions.secret ?? ''}                gadget:
                  $ref: '#/components/schemas/Gadget'
      responses:
        '200':
          description: The widget.
          content: { application/json: { schema: { $ref: '#/components/schemas/Widget' } } }
`;
}

/**
 * Builds a spec through the real pipeline and writes its TypeScript SDK.
 *
 * @param inclusions - the extensions and config entries the build carries.
 * @returns the SDK model, the files written and every finding.
 */
async function buildWidgets(inclusions: ISpecInclusions = {}): Promise<IBuild> {
  const built = await buildWidgetModel(inclusions);
  return { ...built, files: await typeScriptWriter.write(built.model, context) };
}

/**
 * Builds a spec into an SDK model through the real pipeline, without writing it.
 *
 * @param inclusions - the extensions and config entries the build carries.
 * @returns the SDK model and every finding.
 */
async function buildWidgetModel(inclusions: ISpecInclusions = {}): Promise<IModelBuild> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, widgetSpec(inclusions));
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
      `    models: { widget: ${inclusions.widgetEntry ?? 'Widget'}, gadget: Gadget }`,
      '    methods:',
      `      list: ${inclusions.listMethod ?? 'get /widgets'}`,
      '      create: post /widgets',
      '',
    ].join('\n'),
  );
  return buildModelFromFiles(specPath, configPath);
}

/**
 * Builds the referenced-extensions fixture (M2a task 9) through the real pipeline and writes its
 * TypeScript SDK.
 *
 * @returns the SDK model, the files written and every finding.
 */
async function buildReferencedExtensions(): Promise<IBuild> {
  const built = await buildModelFromFiles(
    referencedExtensionsSpecPath,
    referencedExtensionsConfigPath,
  );
  return { ...built, files: await typeScriptWriter.write(built.model, context) };
}

/**
 * Builds a spec and a config on disk into an SDK model through the real pipeline.
 *
 * @param specPath - the spec's path.
 * @param configPath - the config's path.
 * @returns the SDK model and every finding.
 */
async function buildModelFromFiles(specPath: string, configPath: string): Promise<IModelBuild> {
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
  return { model, diagnostics: collector.list() };
}

/** Reads one written file. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  return files.find((file) => file.path === path)?.content ?? '';
}

/** Lists the codes of the findings. */
function codesOf(diagnostics: readonly IDiagnostic[]): string[] {
  return diagnostics.map(({ code }) => code);
}

/** Lists where the findings of one code are located in the spec. */
function pointersOf(diagnostics: readonly IDiagnostic[], code: string): Array<string | undefined> {
  return diagnostics
    .filter((diagnostic) => diagnostic.code === code)
    .map(({ location }) => location.spec?.jsonPointer);
}

const widgetsPath = 'src/resources/widgets.ts';
const widgetsTestPath = 'tests/api-resources/widgets.test.ts';

describe('one target-inclusion rule on every placement (D47, F6, F7)', () => {
  it('a model with skip [go] and only [go, typescript] excludes go only, as a method with the same keys does', async () => {
    const { model, files, diagnostics } = await buildWidgets({
      widgetEntry:
        "{ openapi_uri: '#/components/schemas/Widget', skip: [go], only: [go, typescript] }",
      listMethod: '{ endpoint: get /widgets, skip: [go], only: [go, typescript] }',
    });
    const widgets = model.resources.find(({ name }) => name === 'widgets');

    expect(model.models.find(({ name }) => name === 'Widget')?.excludedTargets).toEqual(['go']);
    expect(widgets?.methods.find(({ name }) => name === 'list')?.excludedTargets).toEqual(['go']);
    expect(codesOf(diagnostics).filter((code) => code === 'Unsupported/SkipAndOnly')).toEqual([
      'Unsupported/SkipAndOnly',
      'Unsupported/SkipAndOnly',
    ]);
    expect(contentOf(files, widgetsPath)).toContain('export interface Widget {');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('a model whose schema says skip [go] and only [go, typescript] excludes go only, with one Unsupported/SkipAndOnly', async () => {
    const { model, diagnostics } = await buildWidgets({
      widget: '      x-stainless-skip: [go]\n      x-stainless-model-only: [go, typescript]\n',
    });

    expect(model.models.find(({ name }) => name === 'Widget')?.excludedTargets).toEqual(['go']);
    expect(codesOf(diagnostics).filter((code) => code === 'Unsupported/SkipAndOnly')).toEqual([
      'Unsupported/SkipAndOnly',
    ]);
  });

  it('a model whose config sets only and whose schema sets skip is excluded by skip alone', async () => {
    const { model, diagnostics } = await buildWidgets({
      widget: '      x-stainless-model-skip: [python]\n',
      widgetEntry: "{ openapi_uri: '#/components/schemas/Widget', only: [typescript] }",
    });

    expect(model.models.find(({ name }) => name === 'Widget')?.excludedTargets).toEqual(['python']);
    expect(codesOf(diagnostics).filter((code) => code === 'Unsupported/SkipAndOnly')).toEqual([
      'Unsupported/SkipAndOnly',
    ]);
  });

  it('x-stainless-skip [typescript] on a property omits it from the interface, the params type and the test value', async () => {
    const { files, model, diagnostics } = await buildWidgets({
      internalCode: '          x-stainless-skip: [typescript]\n',
      hidden: '          x-stainless-skip: [node]\n',
      secret: '                  x-stainless-skip: [typescript]\n',
    });
    const widgets = contentOf(files, widgetsPath);

    expect(
      model.models
        .find(({ name }) => name === 'Widget')
        ?.properties.find(({ wireName }) => wireName === 'internal_code')?.excludedTargets,
    ).toEqual(['typescript']);
    expect(widgets).toContain('export interface Widget {\n  id?: string;\n');
    expect(widgets).not.toContain('internal_code');
    expect(widgets).toContain('export interface Gadget {\n  id: string;\n}');
    expect(widgets).toContain(
      'export interface WidgetCreateParams {\n  gadget: Gadget;\n\n  name: string;\n}',
    );
    expect(widgets).not.toContain('secret');
    expect(contentOf(files, widgetsTestPath)).toContain(
      "await client.widgets.create({ gadget: { id: 'id' }, name: 'name' });",
    );
    expect(contentOf(files, widgetsTestPath)).not.toContain('hidden');
    expect(contentOf(files, widgetsTestPath)).not.toContain('secret');
    expect(codesOf(diagnostics)).not.toContain('Config/NotYetHonoured');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('x-stainless-skip [go, cli] on a union variant keeps it in TypeScript', async () => {
    const plain = await buildWidgets();
    const { files, model, diagnostics } = await buildWidgets({
      firstVariant: '              x-stainless-skip: [go, cli]\n',
    });
    const shape = model.models
      .find(({ name }) => name === 'Widget')
      ?.properties.find(({ wireName }) => wireName === 'shape')?.type;

    expect(shape).toMatchObject({
      kind: 'union',
      variants: [{ excludedTargets: ['go', 'cli'] }, { excludedTargets: [] }],
    });
    expect(files).toEqual(plain.files);
    expect(codesOf(diagnostics)).not.toContain('Config/NotYetHonoured');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('x-stainless-skip [typescript] on a union variant omits it from the union', async () => {
    const plain = await buildWidgets();
    const { files, diagnostics } = await buildWidgets({
      firstVariant: '              x-stainless-skip: [typescript]\n',
    });

    expect(contentOf(plain.files, widgetsPath)).toContain(
      'shape?: Widget.UnionVariant0 | Widget.UnionVariant1;',
    );
    expect(contentOf(plain.files, widgetsPath)).toContain('radius?: number;');
    expect(contentOf(files, widgetsPath)).toContain('shape?: Widget.UnionVariant1;');
    expect(contentOf(files, widgetsPath)).toContain('side?: number;');
    expect(contentOf(files, widgetsPath)).not.toContain('radius');
    expect(codesOf(diagnostics)).not.toContain('Config/NotYetHonoured');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('a schema that sets skip and only is excluded by skip, with one Unsupported/SkipAndOnly where it is written', async () => {
    const { model, diagnostics } = await buildWidgets({
      internalCode:
        '          x-stainless-skip: [go]\n          x-stainless-model-only: [typescript]\n',
    });

    expect(
      model.models
        .find(({ name }) => name === 'Widget')
        ?.properties.find(({ wireName }) => wireName === 'internal_code')?.excludedTargets,
    ).toEqual(['go']);
    expect(pointersOf(diagnostics, 'Unsupported/SkipAndOnly')).toEqual([
      '/components/schemas/Widget/properties/internal_code',
    ]);
  });

  it('a malformed x-stainless-skip on a property is Model/XStainlessInvalidSyntax and excludes nothing', async () => {
    const { model, diagnostics } = await buildWidgets({
      internalCode: '          x-stainless-skip: [klingon]\n',
    });

    expect(
      model.models
        .find(({ name }) => name === 'Widget')
        ?.properties.find(({ wireName }) => wireName === 'internal_code')?.excludedTargets,
    ).toEqual([]);
    expect(pointersOf(diagnostics, 'Model/XStainlessInvalidSyntax')).toEqual([
      '/components/schemas/Widget/properties/internal_code/x-stainless-skip',
    ]);
  });

  it('a property whose union loses every variant to typescript is absent from the interface', async () => {
    const { model } = await buildWidgetModel({
      firstVariant: '              x-stainless-skip: [typescript]\n',
      secondVariant: '              x-stainless-skip: [node]\n',
    });
    const files = await typeScriptWriter.write(model, context);

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(contentOf(files, widgetsPath)).not.toContain('shape');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it('omits a property that is a list of emptied unions, and a body parameter that is an emptied union', async () => {
    const { model } = await buildWidgetModel();
    const omitted = rewriteWidgets(
      model,
      (widget) => ({
        ...widget,
        properties: widget.properties.map((property) =>
          property.wireName === 'internal_code'
            ? {
                ...property,
                type: {
                  kind: TypeReferenceKind.array,
                  items: emptiedUnion,
                  minItems: null,
                  maxItems: null,
                  isNullable: false,
                  namingOverrides: [],
                },
              }
            : property,
        ),
      }),
      (method) => ({
        ...method,
        parameters: method.parameters.map((parameter) =>
          parameter.wireName === 'secret' ? { ...parameter, type: emptiedUnion } : parameter,
        ),
      }),
    );
    const files = await typeScriptWriter.write(omitted, context);

    expect(typeScriptWriter.findUnwritableShapes(omitted)).toEqual([]);
    expect(contentOf(files, widgetsPath)).not.toContain('internal_code');
    expect(contentOf(files, widgetsPath)).not.toContain('secret');
    expect(contentOf(files, widgetsPath)).toContain('name: string;');
  });

  it('drops a union variant that is itself an emptied union, keeping the others', async () => {
    const { model } = await buildWidgetModel();
    const dropped = rewriteWidgets(model, (widget) => ({
      ...widget,
      properties: widget.properties.map((property) =>
        property.type.kind === TypeReferenceKind.union
          ? {
              ...property,
              type: {
                ...property.type,
                variants: property.type.variants.map((variant, index) =>
                  index === 0 ? { ...variant, type: emptiedUnion } : variant,
                ),
              },
            }
          : property,
      ),
    }));
    const files = await typeScriptWriter.write(dropped, context);

    expect(typeScriptWriter.findUnwritableShapes(dropped)).toEqual([]);
    expect(contentOf(files, widgetsPath)).toContain('shape?: Widget.UnionVariant1;');
    expect(contentOf(files, widgetsPath)).not.toContain('radius');
  });

  it.each(emptiedPositions)(
    'refuses an emptied union as %s, where nothing can be omitted, and never writes it (OD-72)',
    async (_position, { rewriteWidget, rewriteMethod }) => {
      const { model } = await buildWidgetModel();
      const rewritten = rewriteWidgets(model, rewriteWidget, rewriteMethod);
      const shapes = typeScriptWriter.findUnwritableShapes(rewritten);

      expect(shapes.map(({ kind, owner }) => ({ kind, owner }))).toEqual(
        expect.arrayContaining([{ kind: UnwritableShapeKind.emptyUnion, owner: 'F21 (phase 2)' }]),
      );
      await expect(typeScriptWriter.write(rewritten, context)).rejects.toThrow(
        'every variant is excluded from typescript',
      );
    },
  );

  it('a schema whose x-stainless-model-only names typescript excludes every other target on its own', async () => {
    const { model, diagnostics } = await buildWidgetModel({
      widget: '      x-stainless-model-only: [typescript]\n',
    });
    const excluded = model.models.find(({ name }) => name === 'Widget')?.excludedTargets ?? [];

    expect(excluded).toEqual(expect.arrayContaining(['go', 'python', 'java', 'cli']));
    expect(excluded).not.toContain('typescript');
    expect(codesOf(diagnostics)).not.toContain('Unsupported/SkipAndOnly');
  });

  it('reports a model whose config sets both keys at its config entry', async () => {
    const { diagnostics } = await buildWidgetModel({
      widgetEntry: "{ openapi_uri: '#/components/schemas/Widget', skip: [go], only: [typescript] }",
    });
    const [finding] = diagnostics.filter(({ code }) => code === 'Unsupported/SkipAndOnly');

    expect(finding?.message).toBe(
      'resources.widgets.models.widget sets both skip and only, so only skip applies.',
    );
    expect(finding?.location.config?.keyPath).toBe('resources.widgets.models.widget');
  });

  it('reports a model whose schema sets both keys at the schema', async () => {
    const { diagnostics } = await buildWidgetModel({
      widget: '      x-stainless-skip: [go]\n      x-stainless-model-only: [typescript]\n',
    });

    expect(pointersOf(diagnostics, 'Unsupported/SkipAndOnly')).toEqual([
      '/components/schemas/Widget',
    ]);
    expect(diagnostics.find(({ code }) => code === 'Unsupported/SkipAndOnly')?.message).toBe(
      'This schema sets both skip and only, so only skip applies.',
    );
  });

  it('says a model whose config and schema each set one key sets both together', async () => {
    const { diagnostics } = await buildWidgetModel({
      widget: '      x-stainless-model-skip: [python]\n',
      widgetEntry: "{ openapi_uri: '#/components/schemas/Widget', only: [typescript] }",
    });

    expect(diagnostics.find(({ code }) => code === 'Unsupported/SkipAndOnly')?.message).toBe(
      'resources.widgets.models.widget and its schema together set both skip and only, so only skip applies.',
    );
  });
});

describe('skip on referenced components, allOf entries and parameter schemas (M2a task 9; F7, F8)', () => {
  it('a property $ref to a component with x-stainless-skip [terraform] raises no NotYetHonoured and changes no TypeScript', async () => {
    const { model, files, diagnostics } = await buildReferencedExtensions();
    const widgets = contentOf(files, widgetsPath);

    expect(findWidgetProperty(model, 'targets')?.excludedTargets).toEqual(['terraform']);
    expect(widgets).toContain('  targets?: Array<string>;');
    expect(widgets).toContain('  action?: Widget.AlwaysUseHttps | Widget.Mirage;');
    expect(codesOf(diagnostics)).not.toContain('Config/NotYetHonoured');
    expect(compileStrictly(files, temporaryDirectory, 'acme')).toEqual({ status: 0, output: '' });
  });

  it("x-stainless-skip: true on a $ref'd integer component omits the property from the interface and the test value", async () => {
    const { model, files } = await buildReferencedExtensions();

    expect(findWidgetProperty(model, 'app_count')?.excludedTargets).toContain('typescript');
    expect(contentOf(files, widgetsPath)).not.toContain('app_count');
    expect(contentOf(files, widgetsTestPath)).not.toContain('app_count');
    expect(contentOf(files, widgetsTestPath)).toContain(
      "await client.widgets.create({ name: 'name' });",
    );
  });

  it("own only [go, typescript] beside a component's only [go] excludes typescript", async () => {
    const { model, files } = await buildReferencedExtensions();

    expect(findWidgetProperty(model, 'region')?.excludedTargets).toContain('typescript');
    expect(findWidgetProperty(model, 'region')?.excludedTargets).not.toContain('go');
    expect(contentOf(files, widgetsPath)).not.toContain('region');
  });

  it('an allOf entry with x-stainless-skip: true leaves the property using that composition out of the written type (ruling 9-a)', async () => {
    const { model, files } = await buildReferencedExtensions();
    const widgets = contentOf(files, widgetsPath);

    expect(findWidgetProperty(model, 'created_at')?.excludedTargets).toContain('typescript');
    expect(findWidgetProperty(model, 'last_seen_at')?.excludedTargets).toContain('typescript');
    expect(widgets).not.toContain('created_at');
    expect(widgets).not.toContain('last_seen_at');
    expect(widgets).toContain('  expires_at?: string;');
  });

  it('a query parameter whose schema has x-stainless-skip [typescript] is left out of the params type', async () => {
    const { model, files } = await buildReferencedExtensions();
    const retrieve = model.resources[0]?.methods.find(({ name }) => name === 'retrieve');

    expect(
      retrieve?.parameters.find(({ wireName }) => wireName === 'legacy')?.excludedTargets,
    ).toEqual(['typescript']);
    expect(contentOf(files, widgetsPath)).toContain('verbose?: boolean;');
    expect(contentOf(files, widgetsPath)).not.toContain('legacy');
  });
});
