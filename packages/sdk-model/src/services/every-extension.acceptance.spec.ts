import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeAll, describe, expect, it } from 'vitest';

import { extensionCatalogue } from '../constants/extension-catalogue.constant.js';
import { honouredExtensions } from '../constants/honoured-extensions.constant.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IEnumTypeReference } from '../interfaces/i-enum-type-reference.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IPropertyModel } from '../interfaces/i-property-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import { buildInlineSdkModel, type IInlineBuild } from './sdk-model-build.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/sdk-model/every-extension/', import.meta.url),
);
const fixtureSpec = readFileSync(join(fixtureDirectory, 'openapi.yml'), 'utf8');
const fixtureConfig = readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8');

/** The codes a misplaced, malformed, unknown or unhonoured extension raises. */
const extensionCodePattern =
  /^(?:Config\/NotYetHonoured|Config\/UndocumentedKey|OAS\/Extension\w+|Method\/XStainless\w+|Model\/XStainless\w+|Model\/DuplicateDefinition|Terraform\/XStainless\w+|Schema\/DeprecationMessageWithoutDeprecation)$/;

/** One catalogued extension and the assertion that its model field is set. */
interface IExtensionFieldCase {
  /** The extension. */
  name: string;
  /** Asserts the field the extension sets, on the built fixture. */
  assertField: (model: ISdkModel) => void;
}

let build: IInlineBuild;

beforeAll(async () => {
  build = await buildInlineSdkModel(fixtureSpec, fixtureConfig);
});

/** The `widgets` resource's method of this name. */
function findMethod(model: ISdkModel, name: string): IMethodModel {
  const method = model.resources[0]?.methods.find((candidate) => candidate.name === name);
  if (method === undefined) {
    throw new Error(`widgets.${name} was not built`);
  }
  return method;
}

/** The declared `Widget` model. */
function findWidget(model: ISdkModel): IModelDefinition {
  const widget = model.models.find(({ name }) => name === 'Widget');
  if (widget === undefined) {
    throw new Error('Widget was not declared');
  }
  return widget;
}

/** The `Widget` property of this wire name. */
function findProperty(model: ISdkModel, wireName: string): IPropertyModel {
  const property = findWidget(model).properties.find(
    (candidate) => candidate.wireName === wireName,
  );
  if (property === undefined) {
    throw new Error(`Widget.${wireName} was not built`);
  }
  return property;
}

/** The type of the `Widget` property of this wire name. */
function typeOf(model: ISdkModel, wireName: string): TypeReference {
  return findProperty(model, wireName).type;
}

/** The members of the `kind` enum. */
function kindEnum(model: ISdkModel): IEnumTypeReference {
  const type = typeOf(model, 'kind');
  if (type.kind !== TypeReferenceKind.enum) {
    throw new Error('Widget.kind is not an enum');
  }
  return type;
}

const extensionFieldCases: readonly IExtensionFieldCase[] = [
  {
    name: 'x-stainless-method',
    assertField: (model): void => {
      expect(findMethod(model, 'list')).toMatchObject({ httpMethod: 'get', path: '/widgets' });
    },
  },
  {
    name: 'x-stainless-deprecation-message',
    assertField: (model): void => {
      expect(findWidget(model).deprecation).toEqual({
        defaultMessage: 'Use the gadget instead.',
        byTarget: [],
      });
    },
  },
  {
    name: 'x-stainless-model',
    assertField: (model): void => {
      expect(findWidget(model).resourcePath).toEqual(['widgets']);
    },
  },
  {
    name: 'x-stainless-skip',
    assertField: (model): void => {
      expect(findWidget(model).excludedTargets).toContain('go');
    },
  },
  {
    name: 'x-stainless-model-skip',
    assertField: (model): void => {
      expect(findWidget(model).excludedTargets).toContain('python');
    },
  },
  {
    // The fixture's schema also sets both skips, so `skip` wins and the only list is ignored (D47).
    name: 'x-stainless-model-only',
    assertField: (model): void => {
      expect(findWidget(model).excludedTargets).toEqual(['python', 'go']);
    },
  },
  {
    name: 'x-stainless-override-schema',
    assertField: (model): void => {
      expect(typeOf(model, 'size')).toMatchObject({ primitive: PrimitiveKind.integer });
    },
  },
  {
    name: 'x-stainless-param',
    assertField: (model): void => {
      expect(findMethod(model, 'create').paramsTypeName).toBe('WidgetBuildParams');
    },
  },
  {
    // F19 (M1b) writes the empty object; the TypeScript writer refuses it until then.
    name: 'x-stainless-empty-object',
    assertField: (model): void => {
      expect(typeOf(model, 'settings')).toMatchObject({ isEmptyObject: true });
    },
  },
  {
    name: 'x-stainless-any',
    assertField: (model): void => {
      expect(typeOf(model, 'metadata')).toMatchObject({ primitive: PrimitiveKind.unknown });
    },
  },
  {
    name: 'x-stainless-naming',
    assertField: (model): void => {
      expect(findWidget(model).namingOverrides).toEqual([
        { target: 'go', category: 'type_name', name: 'GoWidget' },
      ]);
    },
  },
  {
    name: 'x-stainless-variantName',
    assertField: (model): void => {
      expect(typeOf(model, 'shape')).toMatchObject({ variants: [{ name: 'Text' }, {}] });
    },
  },
  {
    name: 'x-stainless-renameMap',
    assertField: (model): void => {
      expect(kindEnum(model).members[0]?.name).toBe('alpha');
    },
  },
  {
    name: 'x-stainless-const',
    assertField: (model): void => {
      expect(typeOf(model, 'fixed')).toMatchObject({
        kind: TypeReferenceKind.constant,
        value: 'only',
      });
    },
  },
  {
    name: 'x-stainless-nominal',
    assertField: (model): void => {
      expect(kindEnum(model).isNominal).toBe(true);
      expect(typeOf(model, 'version')).toMatchObject({
        kind: TypeReferenceKind.constant,
        isNominal: true,
        isAutoFilled: false,
      });
    },
  },
  {
    name: 'x-stainless-enum-deprecations',
    assertField: (model): void => {
      expect(kindEnum(model).members[1]?.deprecation).toBe('Use a instead.');
    },
  },
  {
    // F13 (M1b) acts on the purpose; nothing paginates before then.
    name: 'x-stainless-pagination-property',
    assertField: (model): void => {
      expect(findProperty(model, 'next_page').paginationPurpose).toBe('next_cursor_field');
      expect(findMethod(model, 'list').parameters[0]?.paginationPurpose).toBe('next_cursor_param');
    },
  },
  {
    // F19 (M1b) sends the default; the TypeScript writer refuses it until then.
    name: 'x-stainless-useDefault',
    assertField: (model): void => {
      expect(findMethod(model, 'list').parameters[1]).toMatchObject({
        defaultValue: 20,
        isDefaultSent: true,
      });
    },
  },
  {
    name: 'x-stainless-soft-required',
    assertField: (model): void => {
      expect(findMethod(model, 'list').parameters[1]?.isSoftRequired).toBe(true);
    },
  },
  {
    // On an inline array item (erratum 33-R2); on a declared model it is not honoured.
    name: 'x-stainless-typescript-use-array-suffix',
    assertField: (model): void => {
      expect(typeOf(model, 'parts')).toMatchObject({ items: { hasArraySuffix: true } });
    },
  },
  {
    name: 'x-stainless-go-rename-response-model',
    assertField: (model): void => {
      expect(findWidget(model).keepsGoParamsName).toBe(true);
    },
  },
  {
    name: 'x-stainless-only',
    assertField: (model): void => {
      const [json, multipart] = findMethod(model, 'create').requestMediaTypes;
      expect(json).toEqual({ mediaType: 'application/json', excludedTargets: [] });
      expect(multipart?.mediaType).toBe('multipart/form-data');
      expect(multipart?.excludedTargets).toContain('typescript');
      expect(multipart?.excludedTargets).not.toContain('python');
    },
  },
  {
    name: 'x-stainless-snippets',
    assertField: (model): void => {
      expect(findMethod(model, 'list').snippets).toEqual([
        { target: 'typescript', code: 'const widgets = await client.widgets.list();' },
        { target: 'python', code: 'widgets = client.widgets.list()' },
      ]);
    },
  },
  {
    name: 'x-stainless-examples',
    assertField: (model): void => {
      expect(findMethod(model, 'list').examples).toEqual([
        {
          title: 'List every widget',
          requests: [{ target: 'typescript', code: 'await client.widgets.list();' }],
          response: { id: 'w_1' },
        },
      ]);
    },
  },
  {
    name: 'x-stainless-terraform-configurability',
    assertField: (model): void => {
      expect(findProperty(model, 'id').terraform?.configurability).toBe('computed');
    },
  },
  {
    name: 'x-stainless-collection-type',
    assertField: (model): void => {
      expect(findProperty(model, 'tags').terraform?.collectionType).toBe('set');
    },
  },
  {
    name: 'x-stainless-terraform-always-send',
    assertField: (model): void => {
      expect(findProperty(model, 'id').terraform?.isAlwaysSent).toBe(true);
    },
  },
  {
    // F11 (M1b) sends the keyword; the TypeScript writer refuses it until then.
    name: 'x-stainless-auth',
    assertField: (model): void => {
      expect(model.client.securitySchemes[0]).toMatchObject({
        authKeyword: 'Token',
        isBase64Disabled: true,
      });
    },
  },
  {
    name: 'x-enum-descriptions',
    assertField: (model): void => {
      expect(kindEnum(model).members[0]?.description).toBe('The first kind.');
    },
  },
  {
    // F30 (M10) reads the aliases into the CLI's flags; the model only carries them (M8 task 707).
    name: 'x-stainless-cli-data-alias',
    assertField: (model): void => {
      expect(findProperty(model, 'tags').cliDataAliases).toEqual(['labels', 'widget_tags']);
    },
  },
];

describe('every catalogued extension (F8)', () => {
  it('f8-acceptance-1: every catalogue extension at its placement gives zero extension diagnostics and sets its model field', () => {
    expect(build.diagnostics.filter(({ code }) => extensionCodePattern.test(code))).toEqual([]);
    expect(extensionFieldCases.map(({ name }) => name)).toEqual(
      extensionCatalogue.map(({ name }) => name),
    );
  });

  it.each(extensionFieldCases)('f8-acceptance-1: $name sets its model field', ({ assertField }) => {
    assertField(build.model);
  });

  it('honouredExtensions covers the whole catalogue', () => {
    expect(honouredExtensions.map(({ name }) => name).sort()).toEqual(
      extensionCatalogue.map(({ name }) => name).sort(),
    );
  });
});
