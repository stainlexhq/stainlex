import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import {
  ModelNamingService,
  createSdkModelModule,
  type IMethodModel,
  type ISdkModel,
  type ISecuritySchemeModel,
  type TypeReference,
  ParameterLocation,
  RequestEncoding,
  ResponseKind,
  SecuritySchemeKind,
  TypeReferenceKind,
  UnmodelledShapeKind,
} from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import {
  TargetCheckStep,
  ToolchainKind,
  type IOutputFile,
  type IUnwritableShape,
  surfacePositionsFilePath,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';
import ts from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveJestWorkerCount } from '../constants/jest-worker-count.constant.js';
import { typeNestingLimit } from '../constants/type-nesting-limit.constant.js';
import { replaceOnce } from '../../../../../test/support/replace-once.mjs';
import { ClientBaseSlot } from '../enums/client-base-slot.enum.js';
import type { IClientBaseSlotFill } from '../interfaces/i-client-base-slot-fill.js';
import { createTypescriptModule } from '../typescript.module.js';
import { ClientBaseTemplateService } from './client-base-template.service.js';
import { FileHeaderService } from './file-header.service.js';
import { RuntimeFilesService } from './runtime-files.service.js';
import { TypeScriptExportsMapService } from './typescript-exports-map.service.js';
import { TypeScriptPackageFilesService } from './typescript-package-files.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/acme/m0/', import.meta.url),
);
const context = { generatorVersion: '0.0.0-test' };
/** The 300-level fixture runs the whole spec stage on a large nested schema, which takes seconds. */
const deepBuildTimeoutMs = 30_000;

/**
 * Describes a second scheme: an API key in the header `X-Admin-Key`, so it writes a header of its
 * own beside a bearer scheme's `Authorization`.
 *
 * @param scheme - the scheme to copy the spec pointer from.
 * @returns the API-key scheme `AdminAuth`.
 */
function toAdminKeyScheme(scheme: ISecuritySchemeModel): ISecuritySchemeModel {
  return {
    ...scheme,
    name: 'AdminAuth',
    kind: SecuritySchemeKind.apiKey,
    apiKeyName: 'X-Admin-Key',
    apiKeyLocation: ParameterLocation.header,
  };
}
const deepFixtureDirectory = mkdtempSync(join(tmpdir(), 'stainlex-deep-nesting-'));

afterAll(() => {
  rmSync(deepFixtureDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

/**
 * Builds the SDK model of the acme M0 fixture through the real pipeline, so the writer is tested
 * against the wire names, positional flags and params type names the SDK model really produces.
 *
 * @param directory - the fixture's directory, holding `openapi.yml` and `stainless.yml`.
 * @returns the fixture's SDK model.
 */
async function buildFixtureModel(directory: string = fixtureDirectory): Promise<ISdkModel> {
  const { yamlSourceService } = createSourcePositionsModule();
  const configModule = createConfigModule(yamlSourceService);
  const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
  const { sdkModelBuilderService } = createSdkModelModule(openapiModule, configModule);
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(
    join(directory, 'stainless.yml'),
    collector,
  );
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [join(directory, 'openapi.yml')],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the acme M0 fixture did not load');
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: [], generatedTargets: [] },
      reservedTypeNames: [],
    },
    collector,
  );
}

/**
 * Builds the acme M0 fixture with an object property nested `depth` levels deep in the `Account`
 * model, each level an inline object the writer declares as a nested type.
 *
 * @param depth - how many object levels to nest.
 * @returns the variant's SDK model.
 */
async function buildDeeplyNestedModel(depth: number): Promise<ISdkModel> {
  const levels = Array.from({ length: depth }, (_, level) => {
    const indent = ' '.repeat(8 + level * 4);
    return [`${indent}level${String(level)}:`, `${indent}  type: object`, `${indent}  properties:`];
  });
  const leafIndent = ' '.repeat(8 + depth * 4);
  const nested = [...levels.flat(), `${leafIndent}leaf:`, `${leafIndent}  type: string`];
  const spec = replaceOnce(
    readFileSync(join(fixtureDirectory, 'openapi.yml'), 'utf8'),
    '          nullable: true\n',
    ['          nullable: true', ...nested, ''].join('\n'),
  );
  const directory = mkdtempSync(join(deepFixtureDirectory, `depth-${String(depth)}-`));
  writeFileSync(join(directory, 'openapi.yml'), spec);
  copyFileSync(join(fixtureDirectory, 'stainless.yml'), join(directory, 'stainless.yml'));
  return buildFixtureModel(directory);
}

/**
 * Finds one output file by path.
 *
 * @param files - the writer's output.
 * @param path - the POSIX path to find.
 * @returns the file's content.
 */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

/** One named member of a class declaration, as the TypeScript compiler reads it. */
interface IClassMember {
  /** The member's name. */
  name: string;
  /** Its accessibility; a member with no modifier is public. */
  access: 'public' | 'protected' | 'private';
  /** Whether it is declared `async`. */
  isAsync: boolean;
}

/**
 * Lists the named members of one class in a source text, with their accessibility.
 *
 * @param source - the source text.
 * @param className - the class to read.
 * @returns the members in declaration order; the constructor, which has no name, is left out.
 */
function listClassMembers(source: string, className: string): IClassMember[] {
  const sourceFile = ts.createSourceFile('client.ts', source, ts.ScriptTarget.Latest, true);
  const declaration = sourceFile.statements.find(
    (statement): statement is ts.ClassDeclaration =>
      ts.isClassDeclaration(statement) && statement.name?.text === className,
  );
  if (declaration === undefined) {
    throw new Error(`${className} is not declared`);
  }
  return declaration.members.flatMap((member): IClassMember[] => {
    if (member.name === undefined || !ts.isIdentifier(member.name)) {
      return [];
    }
    const flags = ts.getCombinedModifierFlags(member);
    let access: IClassMember['access'] = 'public';
    if ((flags & ts.ModifierFlags.Private) !== 0) {
      access = 'private';
    } else if ((flags & ts.ModifierFlags.Protected) !== 0) {
      access = 'protected';
    }
    return [{ name: member.name.text, access, isAsync: (flags & ts.ModifierFlags.Async) !== 0 }];
  });
}

/**
 * Builds a map whose values have a type.
 *
 * @param valueType - the values' type.
 * @returns the map: an object with no properties and that type for its extra properties.
 */
function mapOf(valueType: TypeReference): TypeReference {
  return {
    kind: TypeReferenceKind.object,
    properties: [],
    additionalProperties: valueType,
    isClosed: false,
    composedModels: [],
    unmergedTypes: [],
    objectConstraints: null,
    isNullable: false,
    description: null,
    isEmptyObject: false,
    nestedName: null,
    namingOverrides: [],
    hasArraySuffix: false,
  };
}

/**
 * Every path the writer gives the acme M0 fixture, sorted: src/client.ts, the runtime files without
 * core/pagination.ts (no pagination) and neither client-base.ts nor client.d.ts, the root re-export modules, the resource
 * files and the tests.
 */
const acmeOutputPaths: readonly string[] = [
  'src/api-promise.ts',
  'src/client.ts',
  'src/core/api-promise.ts',
  'src/core/error.ts',
  'src/core/resource.ts',
  'src/core/streaming.ts',
  'src/core/uploads.ts',
  'src/error.ts',
  'src/index.ts',
  'src/internal/builtin-types.ts',
  'src/internal/decoders/jsonl.ts',
  'src/internal/decoders/line.ts',
  'src/internal/detect-platform.ts',
  'src/internal/errors.ts',
  'src/internal/headers.ts',
  'src/internal/parse.ts',
  'src/internal/request-options.ts',
  'src/internal/shim-types.ts',
  'src/internal/shims.ts',
  'src/internal/stream-utils.ts',
  'src/internal/to-file.ts',
  'src/internal/types.ts',
  'src/internal/uploads.ts',
  'src/internal/utils.ts',
  'src/internal/utils/base64.ts',
  'src/internal/utils/bytes.ts',
  'src/internal/utils/env.ts',
  'src/internal/utils/log.ts',
  'src/internal/utils/path.ts',
  'src/internal/utils/query.ts',
  'src/internal/utils/sleep.ts',
  'src/internal/utils/uuid.ts',
  'src/internal/utils/values.ts',
  'src/resource.ts',
  'src/resources.ts',
  'src/resources/accounts.ts',
  'src/resources/index.ts',
  'src/resources/top-level.ts',
  'src/streaming.ts',
  'src/uploads.ts',
  'src/version.ts',
  'tests/api-resources/accounts.test.ts',
  'tests/buildHeaders.test.ts',
  'tests/index.test.ts',
  'tests/retries.test.ts',
  'tests/stringifyQuery.test.ts',
];

/** Builds the package files as the writer's own package files service does. */
const packageFilesService = new TypeScriptPackageFilesService(
  new FileHeaderService(),
  new TypeScriptExportsMapService(),
);

/**
 * Keeps the files the writer formats and stamps: everything it writes but its package files and
 * the surface-positions sidecar (task 1360).
 *
 * @param model - the SDK model the files were written from.
 * @param writtenFiles - everything `write` returned.
 */
function listSourceFiles(model: ISdkModel, writtenFiles: readonly IOutputFile[]): IOutputFile[] {
  const packageFilePaths = new Set(packageFilesService.build(model, []).map(({ path }) => path));
  return writtenFiles.filter(
    ({ path }) => !packageFilePaths.has(path) && path !== surfacePositionsFilePath,
  );
}

describe('TypeScriptWriter', () => {
  const { typeScriptWriter } = createTypescriptModule(new ModelNamingService());
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildFixtureModel();
    files = await typeScriptWriter.write(model, context);
  });

  it('answers to the typescript target', () => {
    expect(typeScriptWriter.target).toBe('typescript');
  });

  it('declares tsc as the lint step and jest as the test step, as package bin specifiers, with jest held to its default worker count, capped at 4', () => {
    expect(typeScriptWriter.checkCommands).toEqual([
      {
        step: TargetCheckStep.lint,
        command: 'typescript/bin/tsc',
        toolchain: ToolchainKind.nodePackage,
        args: ['--noEmit', '-p', 'tsconfig.json'],
      },
      {
        step: TargetCheckStep.test,
        command: 'jest/bin/jest.js',
        toolchain: ToolchainKind.nodePackage,
        args: ['--ci', `--maxWorkers=${resolveJestWorkerCount(availableParallelism())}`],
      },
    ]);
  });

  it('writes exactly: src/client.ts, the runtime files without core/pagination.ts (no pagination, H-M7 11) and neither client-base.ts nor client.d.ts, the root re-export modules, src/index.ts, src/resources/accounts.ts, src/resources/index.ts, tests/api-resources/accounts.test.ts, tests/buildHeaders.test.ts, tests/index.test.ts, tests/retries.test.ts, tests/stringifyQuery.test.ts', () => {
    expect(
      listSourceFiles(model, files)
        .map((file) => file.path)
        .sort(),
    ).toEqual(acmeOutputPaths);
    // With no client method types, top-level.ts is still written, as an empty module (AN-M3 7).
    expect(
      contentOf(files, 'src/resources/top-level.ts')
        .split('\n')
        .filter((line) => line !== '' && !line.startsWith('//')),
    ).toEqual(['export {};']);
  });

  it('client.ts declares export class Acme with baseURL default https://api.acme.example', () => {
    const client = contentOf(files, 'src/client.ts');

    expect(client).toContain('export class Acme {');
    expect(client).toContain("this.baseURL = baseURL || 'https://api.acme.example';");
    expect(client).toContain("readEnv('ACME_BASE_URL')");
  });

  it('the generated client imports readEnv from ./internal/utils/env', () => {
    expect(contentOf(files, 'src/client.ts')).toContain(
      "import { readEnv } from './internal/utils/env';",
    );
  });

  it('client.ts reads ACME_API_KEY, names it when missing, and sends it as a bearer token', () => {
    const client = contentOf(files, 'src/client.ts');

    expect(client).toContain("apiKey = readEnv('ACME_API_KEY')");
    expect(client).toContain('The ACME_API_KEY environment variable is missing or empty');
    expect(client).toMatch(/Authorization: `Bearer \$\{this\.apiKey\}`/);
  });

  it('client.ts bakes the retry policy and timeout from the SDK model', () => {
    const client = contentOf(files, 'src/client.ts');

    expect(client).toContain('static DEFAULT_TIMEOUT = 60000;');
    expect(client).toContain('this.maxRetries = opts.maxRetries ?? 2;');
    expect(client).toContain('const firstDelayMs = 0.5 * 1000;');
    expect(client).toContain('const ceilingMs = 8 * 1000;');
  });

  it('accounts.ts declares retrieve(accountID: string, options?: RequestOptions)', () => {
    const accounts = contentOf(files, 'src/resources/accounts.ts');

    expect(accounts).toContain(
      'retrieve(accountID: string, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(accounts).toMatch(/`\/accounts\/\$\{encodeURIComponent\(accountID\)\}`/);
  });

  it('accounts.ts declares create(body: AccountCreateParams, options?: RequestOptions)', () => {
    const accounts = contentOf(files, 'src/resources/accounts.ts');

    expect(accounts).toContain(
      'create(body: AccountCreateParams, options?: RequestOptions): APIPromise<Account> {',
    );
    expect(accounts).toContain("this._client.post('/accounts', { body, ...options })");
  });

  it('accounts.ts declares the models with wire-cased properties and nullability', () => {
    const accounts = contentOf(files, 'src/resources/accounts.ts');

    expect(accounts).toMatch(
      /export interface Account \{\n\s+id: string;\n\n\s+name: string;\n\n\s+nickname: string \| null;\n\}/,
    );
    expect(accounts).toMatch(
      /export interface AccountCreateParams \{\n\s+name: string;\n\n\s+nickname\?: string;\n\}/,
    );
  });

  it('roots the error hierarchy at AcmeError and leaves no runtime placeholder behind', () => {
    expect(contentOf(files, 'src/core/error.ts')).toContain('export class AcmeError extends Error');
    expect(contentOf(files, 'src/core/resource.ts')).toContain(
      "import type { Acme } from '../client';",
    );
    expect(contentOf(files, 'src/index.ts')).toContain('AcmeError,');
    expect(contentOf(files, 'src/index.ts')).toContain(
      "export { APIPromise } from './core/api-promise';",
    );
  });

  it('ships no text about how the SDK was generated: no placeholder and no target writer', () => {
    for (const file of files) {
      expect(file.content, file.path).not.toMatch(
        /target writer|StainlexClient|StainlexError|placeholder/i,
      );
    }
  });

  it('adds the package files, unformatted, with an exports map from the paths of the files above', () => {
    const sourceFiles = listSourceFiles(model, files);
    const packageFiles = files.filter(
      (file) => !sourceFiles.includes(file) && file.path !== surfacePositionsFilePath,
    );

    expect(packageFiles).toEqual(
      packageFilesService.build(
        model,
        sourceFiles.map(({ path }) => path),
      ),
    );
  });

  it('writes the surface-positions sidecar, each type at its namespaced paths (task 1360)', () => {
    expect(JSON.parse(contentOf(files, surfacePositionsFilePath))).toEqual({
      'Acme.Account': 'response',
      'Acme.AccountCreateParams': 'request',
      'Acme.Accounts.Account': 'response',
      'Acme.Accounts.AccountCreateParams': 'request',
    });
  });

  it('stamps every source file with the generator version', () => {
    for (const file of listSourceFiles(model, files)) {
      expect(file.content.split('\n')[0], file.path).toBe(
        '// File generated from our OpenAPI spec by stainlex 0.0.0-test.',
      );
    }
  });

  it('file_header is the first comment of src/client.ts, above the generated-file line', async () => {
    const fileHeader = 'Copyright Acme.\nAll rights reserved.';
    const headedFiles = await typeScriptWriter.write(
      { ...model, client: { ...model.client, fileHeader } },
      context,
    );

    expect(contentOf(headedFiles, 'src/client.ts').split('\n').slice(0, 5)).toEqual([
      '// Copyright Acme.',
      '// All rights reserved.',
      '',
      '// File generated from our OpenAPI spec by stainlex 0.0.0-test.',
      '',
    ]);
    for (const file of listSourceFiles(model, headedFiles)) {
      expect(
        file.content.startsWith('// Copyright Acme.\n// All rights reserved.\n\n'),
        file.path,
      ).toBe(true);
    }
  });

  it('no import specifier in any output file contains a backslash', () => {
    const specifiers = files.flatMap((file) =>
      [...file.content.matchAll(/\bfrom\s+'([^']*)'/g)].map((match) => match[1] ?? ''),
    );

    expect(specifiers.length).toBeGreaterThan(0);
    expect(specifiers.filter((specifier) => specifier.includes('\\'))).toEqual([]);
  });

  it('writes byte-identical output on a second run', async () => {
    expect(await typeScriptWriter.write(model, context)).toEqual(files);
  });

  it('finds nothing to refuse in the acme M0 fixture', () => {
    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
  });

  /**
   * Lists the shapes the writer finds in a variant of the fixture's model.
   *
   * @param variant - the model to search.
   * @returns each shape's kind, pointer, owner and description.
   */
  function findShapes(variant: ISdkModel): readonly IUnwritableShape[] {
    return typeScriptWriter.findUnwritableShapes(variant);
  }

  /** The fixture's model with every method of `accounts` changed by `change`. */
  function withMethods(change: (method: IMethodModel) => IMethodModel): ISdkModel {
    return {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map(change),
      })),
    };
  }

  it(
    'refuses a model nested 300 levels deep, which would exhaust the formatter, located at the model',
    async () => {
      const deepModel = await buildDeeplyNestedModel(300);

      expect(findShapes(deepModel)).toEqual([
        {
          kind: UnwritableShapeKind.nestingDepth,
          specPointer: '/components/schemas/Account',
          configKeyPath: null,
          owner: 'F21 (phase 2)',
          description: `model Account: types nested 301 levels deep, deeper than the ${String(typeNestingLimit)} levels it formats`,
          userPhrase: 'types nested this deeply are not supported',
        },
      ]);
    },
    deepBuildTimeoutMs,
  );

  it('writes a model nested exactly to the limit', async () => {
    const limitModel = await buildDeeplyNestedModel(typeNestingLimit - 1);

    expect(findShapes(limitModel)).toEqual([]);
  });

  it('refuses a map response whose values nest past the limit, as build would fail to format it', () => {
    const leafType = model.models[0]?.properties[0]?.type;
    if (leafType === undefined) {
      throw new Error('the acme Account model has no property');
    }
    const mapResponse = Array.from({ length: 300 }).reduce<TypeReference>(
      (valueType) => mapOf(valueType),
      leafType,
    );
    const mapModel = withMethods((method) =>
      method.name === 'retrieve'
        ? { ...method, responseType: mapResponse, responseTypeName: null }
        : method,
    );

    expect(findShapes(mapModel)).toEqual([
      expect.objectContaining({
        kind: UnwritableShapeKind.nestingDepth,
        description: `the response of method accounts.retrieve: types nested 300 levels deep, deeper than the ${String(typeNestingLimit)} levels it formats`,
      }),
    ]);
  });

  it('lists a cookie key whose name is not an HTTP token rather than dropping the credential', () => {
    const cookieKeyModel: ISdkModel = {
      ...model,
      client: {
        ...model.client,
        securitySchemes: model.client.securitySchemes.map((scheme) => ({
          ...scheme,
          kind: SecuritySchemeKind.apiKey,
          apiKeyName: 'bad name',
          apiKeyLocation: ParameterLocation.cookie,
        })),
      },
    };

    expect(findShapes(cookieKeyModel)).toEqual([
      {
        kind: UnwritableShapeKind.unsupportedSecurityScheme,
        specPointer: '/components/securitySchemes/BearerAuth',
        configKeyPath: null,
        owner: 'F11 (phase 2)',
        description:
          'security scheme BearerAuth: its cookie name "bad name" is sent as a header name, and it is not an HTTP token',
        userPhrase: 'this security scheme is not supported',
      },
    ]);
  });

  it('lists a cookie parameter rather than dropping it, located at its operation', () => {
    const cookieModel = withMethods((method) => ({
      ...method,
      parameters: method.parameters.map((parameter) => ({
        ...parameter,
        location: parameter.isPositional ? parameter.location : ParameterLocation.cookie,
      })),
    }));

    expect(findShapes(cookieModel)).toEqual([
      {
        kind: UnwritableShapeKind.paramsLocation,
        specPointer: '/paths/~1accounts/post',
        configKeyPath: null,
        owner: 'F19 (phase 2)',
        description: 'method accounts.create: params sent in cookie',
        subject: 'accounts.create',
        userPhrase: 'params sent in a header or a cookie are not supported',
      },
    ]);
  });

  it('lists a JSON Lines request body rather than writing the method without it (M2-Q22)', () => {
    const jsonlModel = withMethods((method) => ({
      ...method,
      requestMediaType: method.name === 'create' ? 'application/jsonl' : null,
      requestEncoding: method.name === 'create' ? RequestEncoding.jsonl : null,
    }));

    expect(findShapes(jsonlModel)).toEqual([
      expect.objectContaining({
        kind: UnwritableShapeKind.nonJsonRequestBody,
        owner: 'F15 (M3)',
        description: 'method accounts.create: request body sent as application/jsonl',
      }),
    ]);
  });

  it('lists nothing for a JSON Lines response, which is written as a stream or, unstreamed, read unread (F14, M2b task 73)', () => {
    const jsonLinesModel = withMethods((method) => ({
      ...method,
      responseType: method.name === 'retrieve' ? null : method.responseType,
      responseMediaType:
        method.name === 'retrieve' ? 'application/x-jsonl' : method.responseMediaType,
      responseKind: method.name === 'retrieve' ? ResponseKind.jsonl : method.responseKind,
    }));

    expect(findShapes(jsonLinesModel)).toEqual([]);
  });

  it('lists nothing for a multipart body or a binary response, which are written (F15, M2b task 69)', () => {
    const uploadModel = withMethods((method) => ({
      ...method,
      requestMediaType: method.name === 'create' ? 'multipart/form-data' : null,
      requestEncoding: method.name === 'create' ? RequestEncoding.multipart : null,
      responseType: method.name === 'retrieve' ? null : method.responseType,
      responseMediaType:
        method.name === 'retrieve' ? 'application/octet-stream' : method.responseMediaType,
      responseKind: method.name === 'retrieve' ? ResponseKind.binary : method.responseKind,
    }));

    expect(findShapes(uploadModel)).toEqual([]);
  });

  it('reads application/vnd.api+json; charset=UTF-8 as JSON, so it lists nothing', () => {
    const vendorJsonModel = withMethods((method) => ({
      ...method,
      requestMediaType:
        method.requestMediaType === null ? null : 'application/vnd.api+json; charset=UTF-8',
      responseMediaType: 'Application/JSON; charset=utf-8',
    }));

    expect(findShapes(vendorJsonModel)).toEqual([]);
  });

  it('lists a non-JSON body and a cookie parameter of one method, each once', () => {
    const cookieAndMultipartModel = withMethods((method) => ({
      ...method,
      requestMediaType: method.name === 'create' ? 'application/jsonl' : null,
      requestEncoding: method.name === 'create' ? RequestEncoding.jsonl : null,
      parameters: method.parameters.map((parameter) => ({
        ...parameter,
        location: parameter.isPositional ? parameter.location : ParameterLocation.cookie,
      })),
    }));

    expect(findShapes(cookieAndMultipartModel).map(({ kind }) => kind)).toEqual([
      UnwritableShapeKind.nonJsonRequestBody,
      UnwritableShapeKind.paramsLocation,
    ]);
  });

  it('lists a JSON body with no named fields at its request body rather than writing the method without it', () => {
    const unmodelledModel = withMethods((method) => ({
      ...method,
      unmodelledShapes:
        method.name === 'create'
          ? [
              {
                kind: UnmodelledShapeKind.jsonBodyWithoutFields,
                specPointer: '/paths/~1accounts/post/requestBody',
              },
            ]
          : [],
    }));

    expect(findShapes(unmodelledModel)).toEqual([
      expect.objectContaining({
        kind: UnwritableShapeKind.jsonBodyWithoutFields,
        specPointer: '/paths/~1accounts/post/requestBody',
        owner: 'F19 (phase 2)',
      }),
    ]);
  });

  it('refuses to write a model with an unwritable shape: an internal guard that exits 1', async () => {
    const cookieKeyModel: ISdkModel = {
      ...model,
      client: {
        ...model.client,
        securitySchemes: model.client.securitySchemes.map((scheme) => ({
          ...scheme,
          kind: SecuritySchemeKind.apiKey,
          apiKeyName: 'bad name',
          apiKeyLocation: ParameterLocation.cookie,
        })),
      },
    };

    const writing = typeScriptWriter.write(cookieKeyModel, context);

    await expect(writing).rejects.toMatchObject({
      code: 'unwritableSdkModel',
      exitCode: 1,
      target: 'typescript',
    });
    await expect(writing).rejects.toThrow(
      'security scheme BearerAuth: its cookie name "bad name" is sent as a header name',
    );
  });

  it('lists nothing for two security schemes under per-endpoint security, which each method selects from (protocol task 43)', () => {
    const [scheme] = model.client.securitySchemes;
    const [option] = model.client.options;
    if (scheme === undefined || option === undefined) {
      throw new Error('the acme M0 fixture has a bearer scheme and its option');
    }
    const twoSchemeModel: ISdkModel = {
      ...model,
      client: {
        ...model.client,
        options: [
          ...model.client.options,
          { ...option, name: 'admin_key', securitySchemeName: 'AdminAuth' },
        ],
        securitySchemes: [scheme, toAdminKeyScheme(scheme)],
        isPerEndpointSecurity: true,
      },
    };

    expect(findShapes(twoSchemeModel)).toEqual([]);
  });

  it('lists nothing for a client with no environments, which requires a base URL (M2-Q13)', () => {
    expect(findShapes({ ...model, client: { ...model.client, environments: [] } })).toEqual([]);
  });
});

describe('TypeScriptWriter client base (D71)', () => {
  const { typeScriptWriter } = createTypescriptModule(new ModelNamingService());
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildFixtureModel();
    files = await typeScriptWriter.write(model, context);
  });

  it('hypeman-ts-22f83f9d BaseHypeman: src/client.ts declares Acme alone, holding the request loop and its resources, in the pinned order', () => {
    const client = contentOf(files, 'src/client.ts');
    const landmarks = [
      "import * as Errors from './core/error';",
      "import * as API from './resources/index';",
      'export interface ClientOptions {',
      'export class Acme {',
      'async buildRequest(',
      'accounts: API.Accounts = new API.Accounts(this);',
    ];

    const offsets = landmarks.map((landmark) => client.indexOf(landmark));

    expect(
      offsets.every((offset) => offset >= 0),
      offsets.join(', '),
    ).toBe(true);
    expect(offsets).toEqual([...offsets].sort((first, second) => first - second));
  });

  it('the constructor documents each option with its default, and maxRetries keeps its @default (OD-10)', () => {
    const client = contentOf(files, 'src/client.ts');

    expect(client).toContain(
      "@param {string | undefined} [opts.apiKey=process.env['ACME_API_KEY']]",
    );
    expect(client).toContain(
      "@param {string} [opts.baseURL=process.env['ACME_BASE_URL'] ?? https://api.acme.example]",
    );
    expect(client).toContain('@param {number} [opts.timeout=60000]');
    expect(client).toContain(
      '@param {MergedRequestInit} [opts.fetchOptions] - Extra `RequestInit` options passed to every `fetch` call.',
    );
    expect(client).toContain('@param {number} [opts.maxRetries=2]');
    expect(client).toMatch(/@default 2\n\s*\*\/\n\s*maxRetries\?: number \| undefined;/);
  });

  it('src/index.ts exports Acme and no BaseAcme without enable_treeshaking (H-M7 13)', () => {
    expect(contentOf(files, 'src/index.ts')).toContain(
      "export { Acme, type ClientOptions } from './client';",
    );
  });

  it('no SDK file contains @stainlex-slot, and none ships client-base.ts or client.d.ts', () => {
    for (const file of files) {
      expect(file.content, file.path).not.toContain('@stainlex-slot');
    }
    expect(files.map(({ path }) => path)).not.toContain('src/client-base.ts');
    expect(files.map(({ path }) => path)).not.toContain('src/client.d.ts');
  });

  it('ships src/core/streaming.ts with the fallthrough yield filled in each slot (M2-Q41)', () => {
    const streaming = contentOf(files, 'src/core/streaming.ts');

    expect(streaming).toContain('yield parseEventItem<Item>(sse.data, response.headers);');
    expect(streaming).toContain('yield parseEventItem<Item>(line, undefined);');
  });

  it('ships src/internal/uploads.ts with the multipart array format filled as brackets (F15 contract 4)', () => {
    expect(contentOf(files, 'src/internal/uploads.ts')).toMatch(
      /export const multipartArrayFormat: MultipartArrayFormat =\s+'brackets';/,
    );
  });

  it('BaseStainlexClient becomes Acme in every copied file without enable_treeshaking (H-M7 13)', () => {
    for (const path of ['src/core/api-promise.ts', 'src/internal/parse.ts']) {
      expect(contentOf(files, path), path).toContain("import type { Acme } from '../client';");
    }
    for (const file of files) {
      expect(file.content, file.path).not.toContain('Stainlex');
    }
  });

  it('an unpaginated SDK ships no core/pagination.ts, does not export PagePromise, and leaves the page type out of WithRequestID (H-M7 11)', () => {
    expect(model.paginationSchemes).toEqual([]);
    expect(files.map(({ path }) => path)).not.toContain('src/core/pagination.ts');
    expect(contentOf(files, 'src/index.ts')).not.toContain('PagePromise');
    expect(contentOf(files, 'src/internal/parse.ts')).not.toContain('AbstractPage');
  });

  it('a client with no OAuth2 client-credentials scheme writes none of the token replay (task 44 review I1)', () => {
    const client = contentOf(files, 'src/client.ts');

    expect(client).not.toContain('replayWithFreshToken');
    expect(client).not.toContain('#tokenInvalidators');
    expect(client).not.toContain('#replayedCalls');
    expect(client).not.toContain('status === 401');
    expect(client).not.toContain('ClientCredentialsTokenManager');
  });

  it('the members have the pinned modifiers', () => {
    const members = listClassMembers(contentOf(files, 'src/client.ts'), 'Acme');

    expect(members.filter(({ access }) => access === 'public').map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        'withOptions',
        'buildURL',
        'request',
        'fetchWithTimeout',
        'buildRequest',
        'get',
        'post',
        'patch',
        'put',
        'delete',
      ]),
    );
    expect(
      members
        .filter(({ access }) => access === 'protected')
        .map(({ name }) => name)
        .sort(),
    ).toEqual([
      '_options',
      'authHeaders',
      'defaultIdempotencyKey',
      'defaultQuery',
      'idempotencyHeader',
      'makeStatusError',
      'prepareOptions',
      'prepareRequest',
      'stringifyQuery',
      'validateHeaders',
    ]);
    expect(
      members
        .filter(({ access }) => access === 'private')
        .map(({ name }) => name)
        .sort(),
    ).toEqual([
      '_makeAbort',
      'buildBody',
      'buildHeaders',
      'calculateDefaultRetryTimeoutMillis',
      'fetch',
      'getUserAgent',
      'makeRequest',
      'methodRequest',
      'retryRequest',
      'shouldRetry',
    ]);
    expect(members.filter(({ isAsync }) => isAsync).map(({ name }) => name)).toEqual(
      expect.arrayContaining(['authHeaders']),
    );
  });

  it('buildClientBase renames the placeholders before it fills, so a fill is written verbatim', async () => {
    const runtimeFilesService = new RuntimeFilesService();
    const template = await runtimeFilesService.readClientBaseTemplate();
    const clientBaseTemplateService = new ClientBaseTemplateService(
      [
        {
          listSlotFills: (): IClientBaseSlotFill[] =>
            Object.values(ClientBaseSlot).map((slot) => ({
              slot,
              code: slot === ClientBaseSlot.statics ? '// StainlexClient, as a user wrote it' : '',
            })),
        },
      ],
      runtimeFilesService,
    );

    const clientBase = clientBaseTemplateService.buildClientBase(model, template);

    expect(clientBase).toContain('export class Acme {');
    expect(clientBase).toContain('// StainlexClient, as a user wrote it');
    expect(clientBase).not.toContain('BaseStainlexClient');
  });
});

describe('TypeScriptWriter: a paginated method declares its item, not its list body', () => {
  const { typeScriptWriter } = createTypescriptModule(new ModelNamingService());

  it('finds no unwritable shape in the list body, which is not declared', async () => {
    const model = await buildFixtureModel();
    const leafType = model.models[0]?.properties[0]?.type;
    if (leafType === undefined) {
      throw new Error('the acme Account model has no property');
    }
    const listBody = Array.from({ length: 300 }).reduce<TypeReference>(mapOf, leafType);
    const pagination = {
      schemeName: 'page',
      itemType: leafType,
      itemName: 'Item',
      hasPageAlias: true,
    };
    const paged: ISdkModel = {
      ...model,
      resources: model.resources.map((resource) => ({
        ...resource,
        methods: resource.methods.map((method) =>
          method.name === 'retrieve'
            ? { ...method, responseType: listBody, responseTypeName: 'ListBody', pagination }
            : method,
        ),
      })),
    };

    expect(typeScriptWriter.findUnwritableShapes(paged)).toEqual([]);
  });
});
