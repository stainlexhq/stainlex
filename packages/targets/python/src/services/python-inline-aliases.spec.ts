import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  type IModelDefinition,
  type IObjectTypeReference,
  type ISdkModel,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import { anthropicSurface } from '../test-support/python-surface-fixtures.spec-support.js';
import {
  buildSurfaceModel,
  readPinnedFile,
  repositoryRoot,
} from '../test-support/python-surface.spec-support.js';
import { createTestTypesServices, formatTypeModule } from './python-fixture.spec-support.js';

const { modelFileService } = createTestTypesServices();

/** A plain string. */
const stringType: TypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** A string of the `date` format, which stays refused inside every new shape (task 477). */
const dateType: TypeReference = { ...stringType, format: 'date' };

/**
 * Finds a declared model of the SDK model.
 *
 * @param model - the SDK model.
 * @param name - the model's name.
 * @returns the model.
 */
function requireModel(model: ISdkModel, name: string): IModelDefinition {
  const definition = model.models.find((candidate) => candidate.name === name);
  if (definition === undefined) {
    throw new Error(`no model ${name}`);
  }
  return definition;
}

/**
 * Writes one side of a declared model's module, formatted.
 *
 * @param model - the SDK model.
 * @param definition - the model, possibly changed from the one the SDK model declares.
 * @param side - the response form or the params twin.
 * @returns the module's text.
 */
async function writeModelModule(
  model: ISdkModel,
  definition: IModelDefinition,
  side: PythonTypeSide,
): Promise<string> {
  const modelsByName = new Map(modelFileService.mapModelsByName(model));
  modelsByName.set(definition.name, definition);
  return formatTypeModule(
    modelFileService.buildModelModule(
      definition,
      { modelsByName, casing: model.casing, sortsRequestFields: true },
      side,
    ),
  );
}

/**
 * Says why one side of a declared model is refused.
 *
 * @param model - the SDK model.
 * @param definition - the model, possibly changed.
 * @param side - the side.
 * @returns the refusal's reason, or `null` when the module is written.
 */
function findRefusal(
  model: ISdkModel,
  definition: IModelDefinition,
  side: PythonTypeSide,
): string | null {
  const modelsByName = new Map(modelFileService.mapModelsByName(model));
  modelsByName.set(definition.name, definition);
  try {
    modelFileService.buildModelModule(
      definition,
      { modelsByName, casing: model.casing, sortsRequestFields: true },
      side,
    );
    return null;
  } catch (error) {
    if (error instanceof UnwritableSdkModelException) {
      return error.message;
    }
    throw error;
  }
}

/**
 * Lists the top-level statements' first lines of a module, in order.
 *
 * @param content - the module's text.
 * @returns each line that starts a class, a `TypeAlias`, a call or `__all__`.
 */
function listTopLevelLines(content: string): string[] {
  return content
    .split('\n')
    .filter((line) => /^(class |\w+: TypeAlias|set_pydantic|__all__)/.test(line));
}

/**
 * Reads the names a module's `__all__` lists, however the formatter wraps it.
 *
 * @param content - the module's text.
 * @returns the names, in order.
 */
function readAllNames(content: string): string[] {
  const list = /^__all__ = \[([^\]]*)\]/m.exec(content)?.[1] ?? '';
  return [...list.matchAll(/"(\w+)"/g)].map(([, name]) => name ?? '');
}

/**
 * Reads the inline object a declared object model's property holds.
 *
 * @param definition - the model.
 * @param wireName - the property.
 * @returns the object.
 */
function requireObjectProperty(
  definition: IModelDefinition,
  wireName: string,
): IObjectTypeReference {
  const type = definition.properties.find((property) => property.wireName === wireName)?.type;
  if (type?.kind !== TypeReferenceKind.object) {
    throw new Error(`${definition.name}.${wireName} is no inline object`);
  }
  return type;
}

/**
 * Replaces one property's type of a declared object model.
 *
 * @param definition - the model.
 * @param wireName - the property.
 * @param type - the new type.
 * @returns the changed model.
 */
function withPropertyType(
  definition: IModelDefinition,
  wireName: string,
  type: TypeReference,
): IModelDefinition {
  return {
    ...definition,
    properties: definition.properties.map((property) =>
      property.wireName === wireName ? { ...property, type } : property,
    ),
  };
}

/**
 * Reads a module of openai-python 2.53.0 (`P`, `@5e36cd3`) from the pinned cache.
 *
 * @param path - the module below `src/openai/types/`.
 * @returns its text.
 * @throws Error naming `pnpm reference:fetch` when the module is not cached: a pin is never skipped.
 */
function readOpenAiTypesModule(path: string): string {
  const file = join(
    repositoryRoot,
    'test/reference/.cache/openai-python-2.53.0-source/src/openai/types',
    path,
  );
  if (!existsSync(file)) {
    throw new Error(`${file} is not cached. Run pnpm reference:fetch once (it needs the network).`);
  }
  return readFileSync(file, 'utf8');
}

describe('task 480: inline-object aliases, union list params, and objects with properties and a map', () => {
  let anthropic: ISdkModel;

  beforeAll(async () => {
    anthropic = await buildSurfaceModel(anthropicSurface, false);
  }, 60_000);

  describe('a model aliasing a union of inline objects (ContentBlock)', () => {
    it.each(['realtime/realtime_audio_formats.py', 'realtime/realtime_audio_formats_param.py'])(
      'P %s @5e36cd3 declares the classes before the alias and lists the alias first',
      (path) => {
        const pinned = readOpenAiTypesModule(path);
        const topLevel = listTopLevelLines(pinned);

        expect(pinned.split('\n')[0]).toContain('by Stainless');
        expect(readAllNames(pinned)[0]).toMatch(/^RealtimeAudioFormats(Param)?$/);
        expect(topLevel.slice(1, -1).every((line) => line.startsWith('class '))).toBe(true);
        expect(topLevel.at(-1)).toMatch(/^RealtimeAudioFormats(Param)?: TypeAlias = /);
      },
    );

    it('declares the inline objects before the alias, which keeps the discriminated form, the variants named from themselves under a component root (A types/content_block.py:22-38@40155da; P types/realtime/realtime_audio_formats.py:9-36@5e36cd3, `AudioPCM`; M7 parity round 3)', async () => {
      const content = await writeModelModule(
        anthropic,
        requireModel(anthropic, 'ContentBlock'),
        PythonTypeSide.model,
      );
      const topLevel = listTopLevelLines(content);
      const aliasIndex = topLevel.findIndex((line) => line.startsWith('ContentBlock: TypeAlias'));

      expect(readAllNames(content).slice(0, 2)).toEqual(['ContentBlock', 'ResponseTextBlock']);
      expect(aliasIndex).toBe(topLevel.length - 1);
      expect(topLevel.slice(1, -1).every((line) => /^(class |\w+: TypeAlias = )/.test(line))).toBe(
        true,
      );
      expect(topLevel).toContain('class ResponseTextBlock(BaseModel):');
      expect(
        topLevel.indexOf('class ResponseTextBlockCitationResponseCharLocationCitation(BaseModel):'),
      ).toBeLessThan(topLevel.indexOf('class ResponseTextBlock(BaseModel):'));
      expect(content).toContain(
        readPinnedFile(anthropicSurface, 'types/content_block.py').split('\n')[36],
      );
      expect(content).toContain(
        'ContentBlock: TypeAlias = Annotated[\n    Union[\n        ResponseTextBlock,\n',
      );
    });

    it('lists every nested class and union alias once in __all__, parents first, as an object model does', async () => {
      const content = await writeModelModule(
        anthropic,
        requireModel(anthropic, 'ContentBlock'),
        PythonTypeSide.model,
      );
      const nestedNames = [...content.matchAll(/^(?:class (\w+)\(|(\w+): TypeAlias = )/gm)]
        .map(([, className, aliasName]) => className ?? aliasName)
        .filter((name) => name !== 'ContentBlock');
      const allNames = readAllNames(content);

      expect(allNames[0]).toBe('ContentBlock');
      expect([...allNames.slice(1)].sort()).toEqual([...nestedNames].sort());
    });

    it('still refuses an alias of inline objects holding a date (task 477)', () => {
      const contentBlock = requireModel(anthropic, 'ContentBlock');
      const union = contentBlock.nonObjectType;
      if (union?.kind !== TypeReferenceKind.union) {
        throw new Error('ContentBlock is a union');
      }
      const [first, ...rest] = union.variants;
      const firstProperty =
        first?.type.kind === TypeReferenceKind.object ? first.type.properties[0] : undefined;
      if (first?.type.kind !== TypeReferenceKind.object || firstProperty === undefined) {
        throw new Error('ContentBlock starts with an inline object');
      }
      const dated: IModelDefinition = {
        ...contentBlock,
        nonObjectType: {
          ...union,
          variants: [
            {
              ...first,
              type: {
                ...first.type,
                properties: [{ ...firstProperty, type: dateType }],
              },
            },
            ...rest,
          ],
        },
      };

      expect(findRefusal(anthropic, dated, PythonTypeSide.model)).toContain(
        'a string of the date format',
      );
    });

    it('keeps a method response alias holding a named inline object refused: no pinned response alias declares a class', () => {
      const retrieve = anthropic.resources
        .find(({ name }) => name === 'models')
        ?.methods.find(({ name }) => name === 'retrieve');
      const inputSchema = requireObjectProperty(requireModel(anthropic, 'Tool'), 'input_schema');
      if (retrieve === undefined) {
        throw new Error('A has models.retrieve');
      }
      const namedMap: IObjectTypeReference = { ...inputSchema, properties: [] };

      expect(() =>
        modelFileService.buildResponseModule(
          { ...retrieve, responseType: namedMap, responseTypeName: 'ModelRetrieveResponse' },
          ['types'],
          modelFileService.mapModelsByName(anthropic),
          anthropic.casing,
        ),
      ).toThrow('a method response alias of inline objects');
    });
  });

  describe('a list param of union items (ContentBlockSource, betas)', () => {
    it('writes a list of a union of inline objects as an Iterable of the union alias named for the property (A types/tool_result_block_param.py:17,30@40155da `Content`; M7 parity round 3)', async () => {
      const content = await writeModelModule(
        anthropic,
        requireModel(anthropic, 'ContentBlockSource'),
        PythonTypeSide.params,
      );

      expect(content).toContain('    content: Required[Union[str, Iterable[Content]]]\n');
      expect(content).toContain(
        'Content: TypeAlias = Union[ContentRequestTextBlock, ContentRequestImageBlock]\n',
      );
    });

    it('keeps a list param of a union mixing a scalar and an object refused, as no pinned SDK shows one', () => {
      const source = requireModel(anthropic, 'ContentBlockSource');
      const content = source.properties.find(({ wireName }) => wireName === 'content')?.type;
      const list =
        content?.kind === TypeReferenceKind.union ? content.variants[1]?.type : undefined;
      if (list?.kind !== TypeReferenceKind.array || list.items.kind !== TypeReferenceKind.union) {
        throw new Error('ContentBlockSource.content is a string or a list of a union');
      }
      const [text] = list.items.variants;
      if (text === undefined) {
        throw new Error('the content item union has variants');
      }
      const mixedList: TypeReference = {
        ...list,
        items: { ...list.items, variants: [{ ...text, type: stringType }, text] },
      };

      expect(
        findRefusal(
          anthropic,
          withPropertyType(source, 'content', mixedList),
          PythonTypeSide.params,
        ),
      ).toContain('a list param of union items');
    });
  });

  describe('an object with properties and a map (Tool)', () => {
    it('writes the typed class, its extra config and the alias before the params twin (A types/tool_param.py:12-34@40155da)', async () => {
      const content = await writeModelModule(
        anthropic,
        requireModel(anthropic, 'Tool'),
        PythonTypeSide.params,
      );
      const pinned = readPinnedFile(anthropicSurface, 'types/tool_param.py').split('\n');

      expect(listTopLevelLines(content)).toEqual(listTopLevelLines(pinned.join('\n')));
      expect(content).toContain(
        `\n    ${pinned[20]?.trim() ?? ''}\n\n    ${pinned[22]?.trim() ?? ''}\n\n    ${pinned[24]?.trim() ?? ''}\n`,
      );
      expect(content).toContain('    input_schema: Required[InputSchema]\n');
      expect(content).toContain(`${pinned[8] ?? ''}\n`);
    });

    it('refuses the shape in a model, where no pinned SDK shows it', () => {
      const tool = requireModel(anthropic, 'Tool');

      expect(findRefusal(anthropic, tool, PythonTypeSide.model)).toContain(
        'an object with properties and a map, outside a params type',
      );
    });

    it('still refuses one holding a date (task 477)', () => {
      const tool = requireModel(anthropic, 'Tool');
      const inputSchema = requireObjectProperty(tool, 'input_schema');
      const dated = withPropertyType(tool, 'input_schema', {
        ...inputSchema,
        additionalProperties: dateType,
      });

      expect(findRefusal(anthropic, dated, PythonTypeSide.params)).toContain(
        'a string of the date format',
      );
    });

    it('refuses a Typed class name another class of the module has, through the one clash check', () => {
      const tool = requireModel(anthropic, 'Tool');
      const inputSchema = requireObjectProperty(tool, 'input_schema');
      const sibling: IObjectTypeReference = {
        ...inputSchema,
        additionalProperties: null,
        nestedName: {
          parentNames: ['Tool'],
          name: 'InputSchemaTyped',
          pathNames: ['InputSchemaTyped'],
          isComponentRoot: true,
        },
      };
      const [template] = tool.properties;
      if (template === undefined) {
        throw new Error('Tool has properties');
      }
      const clashing: IModelDefinition = {
        ...tool,
        properties: [...tool.properties, { ...template, wireName: 'sibling', type: sibling }],
      };

      expect(findRefusal(anthropic, clashing, PythonTypeSide.params)).toContain(
        'the name of the types module member InputSchemaTyped',
      );
    });

    it('refuses a map whose values are a named inline object, which its alias would name before the class', () => {
      const tool = requireModel(anthropic, 'Tool');
      const inputSchema = requireObjectProperty(tool, 'input_schema');
      const namedValue: IObjectTypeReference = {
        ...inputSchema,
        additionalProperties: null,
        nestedName: {
          parentNames: ['Tool', 'InputSchema'],
          name: 'Value',
          pathNames: ['InputSchema', 'Value'],
          isComponentRoot: true,
        },
      };
      const withNamedValues = withPropertyType(tool, 'input_schema', {
        ...inputSchema,
        additionalProperties: namedValue,
      });

      expect(findRefusal(anthropic, withNamedValues, PythonTypeSide.params)).toContain(
        'an object with properties and a map of inline objects',
      );
    });

    it('reads an object with no properties and no map as an unknown value, and refuses one marked as empty, which no pinned SDK shows', () => {
      const tool = requireModel(anthropic, 'Tool');
      const inputSchema = requireObjectProperty(tool, 'input_schema');
      const bare = { ...inputSchema, properties: [], additionalProperties: null };
      const findBareRefusal = (isEmptyObject: boolean): string | null =>
        findRefusal(
          anthropic,
          withPropertyType(tool, 'input_schema', { ...bare, isEmptyObject }),
          PythonTypeSide.params,
        );

      expect(findBareRefusal(false)).toBeNull();
      expect(findBareRefusal(true)).toContain('an object with no properties and no map');
    });
  });
});
