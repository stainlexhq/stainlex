import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { createGoModule } from '@stainlex/target-go';
import { createPythonModule } from '@stainlex/target-python';
import { createTypescriptModule } from '@stainlex/target-typescript';
import type {
  IOutputFile,
  ISdkJsonDeclaration,
  ISdkJsonMethodDeclaration,
  ISdkJsonTypeDeclaration,
  ISdkTargetWriter,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { buildFixtureModel as buildNamedSpecModel } from '../../../targets/python/test/fixture-model.js';
import { buildFixtureModel } from '../../../writer-kit/test/fixture-model.js';
import type { ISdkJsonSnippetSource } from '../interfaces/i-sdk-json-snippet-source.js';
import { createSdkJsonModule } from '../sdk-json.module.js';
import { listWrittenFields, squash } from './declaration-oracle.spec-support.js';

/** The languages with a declaration writer. */
const languages = ['typescript', 'python', 'go'] as const;

type Declarations = Readonly<Record<string, ISdkJsonDeclaration>>;

const toFixtureDirectory = (name: string): string =>
  fileURLToPath(new URL(`../../../../test/fixtures/${name}/`, import.meta.url));

const modelNamingService = new ModelNamingService();
const typescriptModule = createTypescriptModule(modelNamingService);
const pythonModule = createPythonModule(modelNamingService);
const goModule = createGoModule(modelNamingService);
const writers: Readonly<Record<(typeof languages)[number], ISdkTargetWriter>> = {
  typescript: typescriptModule.typeScriptWriter,
  python: pythonModule.pythonWriter,
  go: goModule.goWriter,
};
const sources: ISdkJsonSnippetSource[] = [
  { language: 'typescript', codeSnippetService: typescriptModule.codeSnippetService },
  { language: 'python', codeSnippetService: pythonModule.codeSnippetService },
  { language: 'go', codeSnippetService: goModule.codeSnippetService },
].map((source, index) => ({
  ...source,
  languageProfile: writers[languages[index] ?? 'go'].languageProfile,
}));
const { sdkJsonService } = createSdkJsonModule();

/** Builds a model's declarations, by language. */
function buildDecls(model: ISdkModel): Readonly<Record<string, Declarations>> {
  return sdkJsonService.build(model, sources, {}).decls;
}

/** Tells a method's declaration from a type's. */
function isMethod(declaration: ISdkJsonDeclaration): declaration is ISdkJsonMethodDeclaration {
  return declaration.kind.endsWith('Function');
}

/** Finds a method's declaration by its path under `(resource) `. */
function findMethod(decls: Declarations, path: string): ISdkJsonMethodDeclaration {
  const declaration = decls[`(resource) ${path}`];
  if (declaration === undefined || !isMethod(declaration)) {
    throw new Error(`no method ${path}`);
  }
  return declaration;
}

/** Finds the declaration of a type, a field or a response. */
function findType(decls: Declarations, path: string | undefined): ISdkJsonTypeDeclaration {
  const declaration = decls[path ?? ''];
  if (declaration === undefined || isMethod(declaration)) {
    throw new Error(`no declaration at ${path}`);
  }
  return declaration as ISdkJsonTypeDeclaration;
}

/** Lists the declarations a declaration names below it. */
function listChildren(
  decls: Declarations,
  parent: ISdkJsonTypeDeclaration,
): ISdkJsonTypeDeclaration[] {
  return parent.children.map((path) => findType(decls, path));
}

/** The fields `accounts.create` sends, wherever the language puts them. */
function listCreateFields(decls: Declarations): ISdkJsonTypeDeclaration[] {
  const parameters = findMethod(decls, 'accounts > (method) create').paramsChildren.map((path) =>
    findType(decls, path),
  );
  const [only] = parameters;
  return parameters.length === 1 && only !== undefined ? listChildren(decls, only) : parameters;
}

let model: ISdkModel;
let decls: Readonly<Record<string, Declarations>>;
const files: Record<string, readonly IOutputFile[]> = {};

beforeAll(async () => {
  // The declarations alone: the snippets of the same document have their own specs.
  for (const { codeSnippetService } of sources) {
    vi.spyOn(codeSnippetService, 'renderMethodSnippets').mockReturnValue(null);
  }
  model = await buildFixtureModel(toFixtureDirectory('declarations'), languages);
  decls = buildDecls(model);
  for (const language of languages) {
    files[language] = await writers[language].write(model, {
      generatorVersion: '0.0.0-test',
      dependencyReleases: new Map(),
      sdkJson: null,
    });
  }
}, 120_000);

afterAll(() => {
  vi.restoreAllMocks();
});

describe.each(languages)('the %s declarations of SDKJSON (M20 task 1570)', (language) => {
  it('declares every method and type exactly as the generated SDK does', () => {
    const sdkSource = (files[language] ?? []).map(({ content }) => squash(content)).join('\n');
    const declarations = Object.values(decls[language] ?? {});
    expect(declarations.length).toBeGreaterThan(60);
    for (const declaration of declarations) {
      const { text = '' } = declaration as ISdkJsonTypeDeclaration;
      const isNamed = !declaration.kind.endsWith('Reference') || /^\w/.test(text);
      if (isNamed) {
        expect(sdkSource, declaration.stainlessPath).toContain(squash(text));
      }
    }
  });

  it('declares every field of every type it declares, and no other', () => {
    const own = decls[language] ?? {};
    const checked: string[] = [];
    for (const declaration of Object.values(own)) {
      const isOwnFields = !isMethod(declaration) && !('modelPath' in declaration);
      const type = declaration as ISdkJsonTypeDeclaration;
      const fields = isOwnFields ? listChildren(own, type) : [];
      if (fields.length > 0 && fields.every(({ kind }) => kind.endsWith('Property'))) {
        const typeText = type.typeText ?? type.ident ?? '';
        const typeName =
          /(\w+)\W*$/.exec(typeText.replace(/ \| (?:null|undefined)/g, ''))?.[1] ?? '';
        const written = listWrittenFields(language, files[language] ?? [], typeName);
        const declared = fields.map(({ text }) => squash(text)).sort();
        expect(
          written.map((names) => [...names].sort()),
          declaration.stainlessPath,
        ).toContainEqual(declared);
        checked.push(typeName);
      }
    }
    expect(new Set(checked).size).toBeGreaterThan(8);
  });

  it('names only declarations that exist', () => {
    const own = decls[language] ?? {};
    for (const declaration of Object.values(own)) {
      const paths = isMethod(declaration)
        ? [...declaration.paramsChildren, ...declaration.responseChildren]
        : (declaration as ISdkJsonTypeDeclaration).children;
      const references = [...JSON.stringify(declaration).matchAll(/"\$ref":"([^"]+)"/g)];
      for (const path of [...paths, ...references.map(([, reference = '']) => reference)]) {
        expect(own).toHaveProperty([path]);
      }
    }
  });

  it('orders parameters in the shared field order', () => {
    const names = listCreateFields(decls[language] ?? {}).map(({ key, ident }) => key ?? ident);
    expect(names.map((name) => name?.toLowerCase().replaceAll('_', ''))).toEqual([
      'accounttype',
      'contacts',
      'name',
      'address',
      'limits',
      'metadata',
      'nickname',
      'zipcode',
    ]);
  });

  it('writes a nested response tree with nullable and deprecated flags', () => {
    const own = decls[language] ?? {};
    const { responseChildren } = findMethod(own, 'accounts > (method) summarize');
    const [balance, note, oldTotal] = listChildren(own, findType(own, responseChildren[0]));
    expect(balance).toMatchObject({ optional: false, nullable: false });
    expect(note).toMatchObject({ optional: true, nullable: true, docstring: 'A note.' });
    expect(oldTotal).toMatchObject({ optional: true, deprecated: true });
    const [amount, currency] = balance === undefined ? [] : listChildren(own, balance);
    expect(amount).toMatchObject({ constraints: { minimum: 0 }, optional: false });
    expect(currency).toMatchObject({ childrenParentSchema: 'enum', optional: true });
    expect(currency?.children).toHaveLength(2);
  });

  it('carries a default among the constraints (M20 task 1573)', () => {
    const constraints = Object.values(decls[language] ?? {}).flatMap((declaration) =>
      isMethod(declaration) ? [] : [(declaration as ISdkJsonTypeDeclaration).constraints],
    );
    expect(constraints).toContainEqual({ minimum: 1, maximum: 100, default: 20 });
  });

  it('writes the same bytes on two runs', () => {
    expect(JSON.stringify(buildDecls(model)[language])).toBe(JSON.stringify(decls[language]));
  });
});

describe('the signatures (M20 task 1570)', () => {
  it('writes the signature the TypeScript SDK declares for accounts.create', () => {
    expect(findMethod(decls.typescript ?? {}, 'accounts > (method) create')).toEqual({
      kind: 'TSDeclFunction',
      stainlessPath: '(resource) accounts > (method) create',
      ident: 'create',
      qualified: 'client.accounts.create',
      signature: {
        parameters: [
          {
            ident: 'body',
            optional: false,
            type: { kind: 'TSTypeReference', ident: 'AccountCreateParams' },
          },
          {
            ident: 'options',
            optional: true,
            type: { kind: 'TSTypeReference', ident: 'RequestOptions' },
          },
        ],
        returns: {
          kind: 'TSTypeReference',
          ident: 'APIPromise',
          typeParameters: [
            {
              kind: 'TSTypeReference',
              ident: 'Account',
              $ref: '(resource) accounts > (model) account > (schema)',
            },
          ],
        },
      },
      text: 'create(body: AccountCreateParams, options?: RequestOptions): APIPromise<Account>',
      paramsChildren: ['(resource) accounts > (method) create > (param) body'],
      responseChildren: ['(resource) accounts > (method) create > (response)'],
    });
  });

  it('writes the signature the Python SDK declares for accounts.cards.retrieve', () => {
    const method = findMethod(decls.python ?? {}, 'accounts.cards > (method) retrieve');
    expect(method.qualified).toBe('accounts.cards.retrieve');
    expect(method.text).toMatch(
      /^def retrieve\(self, card_id: str, \*, account_id: str, expand: bool \| Omit = omit, extra_headers: .*\) -> CardRetrieveResponse$/,
    );
    expect(method.paramsChildren.map((path) => path.split(' ').at(-1))).toEqual([
      'card_id',
      'account_id',
      'expand',
    ]);
  });

  it('writes the signature the Go SDK declares for accounts.list, its page taken off', () => {
    const method = findMethod(decls.go ?? {}, 'accounts > (method) list');
    expect(method.qualified).toBe('client.Accounts.List');
    expect(method.text).toBe(
      'func (r *AccountService) List(ctx context.Context, query AccountListParams, opts ...option.RequestOption) (res *pagination.CursorPage[Account], err error)',
    );
    expect(method.paramsChildren).toEqual(['(resource) accounts > (method) list > (param) query']);
    expect(findType(decls.go ?? {}, method.responseChildren[0])).toMatchObject({
      typeText: 'Account',
      modelPath: '(resource) accounts > (model) account',
    });
  });

  it('declares a union model by its variants, and a page’s inherited parameter', () => {
    const own = decls.typescript ?? {};
    const pet = findType(own, '(resource) pets > (model) pet > (schema)');
    expect(pet).toMatchObject({ kind: 'TSDeclTypeAlias', childrenParentSchema: 'union' });
    expect(listChildren(own, pet).map(({ typeText }) => typeText)).toEqual(['Cat', 'Dog']);
    const { paramsChildren } = findMethod(own, 'accounts > (method) list');
    const names = listChildren(own, findType(own, paramsChildren[0])).map(({ key }) => key);
    expect(names).toEqual(['after', 'page_size']);
  });

  it('names the class each SDK raises for a status (M20 task 1573)', () => {
    const { metadata } = sdkJsonService.build(model, sources, {});
    expect(metadata.typescript?.errorClassNames['404']).toBe('NotFoundError');
    expect(metadata.python?.errorClassNames).toMatchObject({
      '404': 'NotFoundError',
      default: 'APIStatusError',
    });
    expect(metadata.go?.errorClassNames).toEqual({ default: 'Error' });
  });

  it('declares nothing for a model the target refuses', () => {
    const targetModel = { ...model, targetPackages: [], pythonTarget: null, goTarget: null };
    const refusing = sources
      .filter(({ language }) => language !== 'typescript')
      .map((source) => ({ ...source, targetModel }));
    const { http, ...sdkDecls } = sdkJsonService.build(model, refusing, {}).decls;
    expect(sdkDecls).toEqual({ python: {}, go: {} });
    expect(http).not.toEqual({});
  });

  it('declares a method only in the languages that write it', () => {
    const path = '(resource) accounts > (method) import';
    expect(languages.filter((language) => decls[language]?.[path] !== undefined)).toEqual([
      'typescript',
    ]);
  });

  it('declares the client’s own methods and the v1 Go surface', async () => {
    const clientModel = await buildFixtureModel(toFixtureDirectory('sdk-json'), ['typescript']);
    const clientDecls = buildDecls(clientModel).typescript ?? {};
    expect(findMethod(clientDecls, '$client > (method) health')).toMatchObject({
      qualified: 'client.health',
      text: 'health(options?: RequestOptions): APIPromise<HealthResponse>',
    });
    const v1Fixture = await buildFixtureModel(toFixtureDirectory('determinism/go'), ['go']);
    const goTarget = { target: 'go', packageName: 'acme', modulePath: 'example.invalid/acme-go' };
    const v1Decls = buildDecls({ ...v1Fixture, goTarget }).go ?? {};
    const texts = Object.values(v1Decls).map((declaration) =>
      isMethod(declaration) ? '' : (declaration as ISdkJsonTypeDeclaration).text,
    );
    expect(texts).toEqual(expect.arrayContaining(['Nickname param.Field[string]', 'ID string']));
  });
});

describe('petstore-v3 (M20 task 1570)', () => {
  it('writes the declarations of every language', async () => {
    const petstore = await buildNamedSpecModel(
      toFixtureDirectory('openapi/petstore-v3'),
      languages,
      'openapi.json',
    );
    // Go refuses the fixture's shared Pet, which uses models that are not: Go's is declared in pets.
    const goPetstore = {
      ...petstore,
      models: petstore.models.map((definition) => ({ ...definition, resourcePath: ['pets'] })),
    };
    const petstoreDecls: Readonly<Record<string, Declarations>> = {
      ...buildDecls(petstore),
      go: buildDecls(goPetstore).go ?? {},
    };
    const outline = [...languages, 'http'].map((language) =>
      Object.values(petstoreDecls[language] ?? {})
        .map((declaration) => {
          // An HTTP method has a name and no signature.
          const {
            stainlessPath,
            kind,
            ident,
            text = ident,
          } = declaration as Partial<ISdkJsonTypeDeclaration>;
          return `${stainlessPath} | ${kind} | ${text}`;
        })
        .join('\n'),
    );
    expect(outline.every((text) => text !== '')).toBe(true);
    expect(outline.join('\n\n')).toMatchSnapshot();
  });
});
