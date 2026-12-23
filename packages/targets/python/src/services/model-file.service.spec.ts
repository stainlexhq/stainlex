import {
  type IModelDefinition,
  type IPrimitiveTypeReference,
  type ISdkModel,
  ModelWireUse,
  PrimitiveKind,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonTypeModule } from '../interfaces/i-python-type-module.js';
import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import {
  buildAliasModels,
  createTestTypesServices,
  defaultCasing,
  formatTypeModule,
  withPythonPackage,
} from './python-fixture.spec-support.js';

const { modelFileService, typesIndexService, pythonLayoutService } = createTestTypesServices();

/** A schema-less value, what the SDK model reads `{}` as. */
const unknownType: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.unknown,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** Finds one declared model of a fixture model. */
function requireDefinition(model: ISdkModel, name: string): IModelDefinition {
  const definition = model.models.find((candidate) => candidate.name === name);
  if (definition === undefined) {
    throw new Error(`no model ${name}`);
  }
  return definition;
}

/** Finds one written module by its path. */
function requireModule(modules: readonly IPythonTypeModule[], path: string): IPythonTypeModule {
  const module = modules.find(({ modulePath }) => modulePath.join('/') === path);
  if (module === undefined) {
    throw new Error(`no module ${path}`);
  }
  return module;
}

describe('ModelFileService and TypesIndexService (M5a task 409)', () => {
  let serialisation: ISdkModel;
  let pagination: ISdkModel;

  beforeAll(async () => {
    [serialisation, pagination] = await Promise.all([
      buildConformanceFixtureModel('serialisation'),
      buildConformanceFixtureModel('pagination'),
    ]);
  });

  it('writes a model: required fields first, an optional enum as Optional[Literal[...]] = None', async () => {
    const item = requireModule(modelFileService.buildModelModules(serialisation), 'types/item');
    const content = await formatTypeModule(item);

    expect(content).toContain(
      'class Item(BaseModel):\n    id: str\n\n    name: str\n\n    status: Optional[Literal["active", "closed"]] = None\n',
    );
    expect(content).toMatchSnapshot('serialisation types/item.py');
  });

  it('writes an aliased field through FieldInfo, required and optional (O types/agency_retrieve_response.py:27@b90fe1f)', async () => {
    const item = requireDefinition(serialisation, 'Item');
    const [id, name] = item.properties;
    if (id === undefined || name === undefined) {
      throw new Error('Item has id and name');
    }
    const aliased: IModelDefinition = {
      ...item,
      properties: [
        { ...id, wireName: 'itemId' },
        { ...name, wireName: 'display.name', isRequired: false },
      ],
    };
    const content = await formatTypeModule(
      modelFileService.buildModelModule(
        aliased,
        {
          modelsByName: new Map([['Item', aliased]]),
          casing: defaultCasing,
          sortsRequestFields: true,
        },
        PythonTypeSide.model,
      ),
    );

    expect(content).toContain('from pydantic import Field as FieldInfo\n');
    expect(content).toContain('    item_id: str = FieldInfo(alias="itemId")\n');
    expect(content).toContain(
      '    display_name: Optional[str] = FieldInfo(alias="display.name", default=None)\n',
    );
    expect(content).toMatchSnapshot('serialisation types/item.py, aliased');
  });

  it('writes a required nullable field as Optional[T] = None (A types/message.py:78@40155da)', async () => {
    const item = requireDefinition(serialisation, 'Item');
    const [id] = item.properties;
    if (id === undefined) {
      throw new Error('Item has an id');
    }
    const nullable: IModelDefinition = {
      ...item,
      properties: [{ ...id, type: { ...id.type, isNullable: true } }],
    };
    const content = await formatTypeModule(
      modelFileService.buildModelModule(
        nullable,
        {
          modelsByName: new Map([['Item', nullable]]),
          casing: defaultCasing,
          sortsRequestFields: true,
        },
        PythonTypeSide.model,
      ),
    );

    expect(content).toContain('    id: Optional[str] = None\n');
  });

  it('refuses a model that names itself, or two that name each other, which would import circularly', () => {
    const item = requireDefinition(serialisation, 'Item');
    const [id] = item.properties;
    if (id === undefined) {
      throw new Error('Item has an id');
    }
    const toReference = (name: string): IModelDefinition['properties'][number] => ({
      ...id,
      wireName: 'next',
      isRequired: false,
      type: { kind: TypeReferenceKind.model, name, isNullable: false, isEmptyObject: false },
    });
    const node = { ...item, name: 'Node', properties: [toReference('Node')] };
    const left = { ...item, name: 'Left', properties: [toReference('Right')] };
    const right = { ...item, name: 'Right', properties: [toReference('Left')] };
    const modelsByName = new Map([
      ['Node', node],
      ['Left', left],
      ['Right', right],
    ]);

    for (const definition of [node, left]) {
      expect(() =>
        modelFileService.buildModelModule(
          definition,
          { modelsByName, casing: defaultCasing, sortsRequestFields: true },
          PythonTypeSide.model,
        ),
      ).toThrow(/a recursive model/);
    }
  });

  it('writes a params twin beside a model a request also sends (A types/text_block_param.py:14@40155da)', async () => {
    const item = { ...requireDefinition(serialisation, 'Item'), wireUse: ModelWireUse.both };
    const modules = modelFileService.buildModelModules({ ...serialisation, models: [item] });
    const content = await formatTypeModule(requireModule(modules, 'types/item_param'));

    expect(modules.map(({ modulePath }) => modulePath.join('/'))).toEqual([
      'types/item',
      'types/item_param',
    ]);
    expect(content).toContain('from __future__ import annotations\n');
    expect(content).toContain(
      'class ItemParam(TypedDict, total=False):\n    id: Required[str]\n\n    name: Required[str]\n\n    status: Literal["active", "closed"]\n',
    );
  });

  it('writes the twin alone for a model only requests send (A types/metadata_param.py@40155da)', () => {
    const item = { ...requireDefinition(serialisation, 'Item'), wireUse: ModelWireUse.request };
    const modules = modelFileService.buildModelModules({ ...serialisation, models: [item] });

    expect(modules.map(({ modulePath }) => modulePath.join('/'))).toEqual(['types/item_param']);
  });

  it('writes every pagination model, and the index re-exporting each with X as X', async () => {
    const modules = modelFileService.buildModelModules(pagination);
    const [index] = typesIndexService.buildIndexFiles(
      withPythonPackage(pagination, 'conformance_pagination'),
      modules,
    );

    expect(modules.map(({ exportedName }) => exportedName)).toEqual([
      'Card',
      'Account',
      'Transfer',
      'Payout',
      'Invoice',
      'Event',
      'Charge',
      'Refund',
    ]);
    expect(index?.path).toBe('src/conformance_pagination/types/__init__.py');
    expect(index?.content).toContain('from __future__ import annotations\n');
    expect(index?.content).toContain('from .card import Card as Card\n');
    expect(await formatTypeModule(requireModule(modules, 'types/card'))).toMatchSnapshot(
      'pagination types/card.py',
    );
  });

  it('writes a $shared model under types/shared and re-exports it through .shared', () => {
    const shared = { ...requireDefinition(pagination, 'Card'), resourcePath: ['$shared'] };
    const modules = modelFileService.buildModelModules({ ...pagination, models: [shared] });
    const files = typesIndexService.buildIndexFiles(
      withPythonPackage(pagination, 'conformance_pagination'),
      modules,
    );

    expect(modules.map(({ modulePath }) => modulePath.join('/'))).toEqual(['types/shared/card']);
    expect(modules[0]?.content).toContain('from ..._models import BaseModel\n');
    expect(files.map(({ path, content }) => [path, content])).toEqual([
      [
        'src/conformance_pagination/types/__init__.py',
        'from __future__ import annotations\n\nfrom .shared import Card as Card\n',
      ],
      ['src/conformance_pagination/types/shared/__init__.py', 'from .card import Card as Card\n'],
    ]);
  });
  it('writes a model that is not an object as a TypeAlias, and a closed enum both sides use with no twin (A types/model.py:8; web_search_tool_result_error_code.py:7@40155da, task 481)', async () => {
    const aliasModels = buildAliasModels(requireDefinition(serialisation, 'Item'));
    const modules = modelFileService.buildModelModules({ ...serialisation, models: aliasModels });
    const status = await formatTypeModule(requireModule(modules, 'types/status'));

    expect(status).toContain('from typing_extensions import Literal, TypeAlias\n');
    expect(status).toContain(
      '__all__ = ["Status"]\n\nStatus: TypeAlias = Literal["open", "closed"]\n',
    );
    expect(modules.map(({ modulePath }) => modulePath.join('/'))).not.toContain(
      'types/status_param',
    );
    expect(status).toMatchSnapshot('types/status.py');
  });

  it('keeps the params twin of a closed enum only requests use, which no pinned SDK shows (UNCONFIRMED, task 481)', () => {
    const aliasModels = buildAliasModels(requireDefinition(serialisation, 'Item')).map(
      (definition) =>
        definition.name === 'Status'
          ? { ...definition, wireUse: ModelWireUse.request }
          : definition,
    );
    const modulePaths = modelFileService
      .buildModelModules({ ...serialisation, models: aliasModels })
      .map(({ modulePath }) => modulePath.join('/'));

    expect(modulePaths).toContain('types/status_param');
    expect(modulePaths).not.toContain('types/status');
  });

  it('writes a discriminated union model as Annotated[Union[...], PropertyInfo(discriminator=...)] (A types/content_block.py:22-37@40155da)', async () => {
    const aliasModels = buildAliasModels(requireDefinition(serialisation, 'Item'));
    const modules = modelFileService.buildModelModules({ ...serialisation, models: aliasModels });
    const shape = await formatTypeModule(requireModule(modules, 'types/shape'));
    const drawing = await formatTypeModule(requireModule(modules, 'types/drawing'));

    expect(shape).toContain(
      'Shape: TypeAlias = Annotated[Union[Circle, Square], PropertyInfo(discriminator="kind")]\n',
    );
    expect(shape).toContain('from .._utils import PropertyInfo\n');
    expect(drawing).toContain('    shape: Shape\n\n    status: Optional[Status] = None\n');
    expect(shape).toMatchSnapshot('types/shape.py');
  });

  it('writes the params twin of a $shared model to types/shared_params under the model name, as NP does (NP types/shared_params/condition.py:11@bed392ec; task 1327)', async () => {
    const shared = {
      ...requireDefinition(pagination, 'Card'),
      resourcePath: ['$shared'],
      wireUse: ModelWireUse.both,
    };
    const module = modelFileService.buildModelModule(
      shared,
      {
        modelsByName: new Map([['Card', shared]]),
        casing: defaultCasing,
        sortsRequestFields: true,
      },
      PythonTypeSide.params,
    );

    expect(module.modulePath).toEqual(['types', 'shared_params', 'card']);
    expect(await formatTypeModule(module)).toContain('class Card(TypedDict, total=False):\n');
  });

  it('writes a method list response as its TypeAlias module, a map response too (H types/workspace_search_response.py:1-10, peer_working_representation_response.py:8@9be4f05; task 436)', async () => {
    const auth = withPythonPackage(await buildConformanceFixtureModel('auth'), 'acme');
    const resources = pythonLayoutService.listWrittenResources(auth);
    const modelsByName = modelFileService.mapModelsByName(auth);
    const modules = modelFileService.buildResponseModules(resources, modelsByName, auth.casing);

    expect(modules.map(({ modulePath }) => modulePath.join('/'))).toEqual([
      'types/record_list_response',
      'types/record_search_response',
    ]);
    const content = await formatTypeModule(requireModule(modules, 'types/record_list_response'));
    expect(content).toBe(
      'from typing import List\nfrom typing_extensions import TypeAlias\n\nfrom .record import Record\n\n__all__ = ["RecordListResponse"]\n\nRecordListResponse: TypeAlias = List[Record]\n',
    );
    const search = resources[0]?.resource.methods.find(({ name }) => name === 'search');
    const retrieve = resources[0]?.resource.methods.find(({ name }) => name === 'retrieve');
    if (search === undefined || retrieve === undefined) {
      throw new Error('records has search and retrieve');
    }
    const map = modelFileService.buildResponseModule(
      {
        ...search,
        responseTypeName: 'RecordSearchResponse',
        responseType: {
          kind: TypeReferenceKind.object,
          properties: [],
          additionalProperties: unknownType,
          isClosed: false,
          composedModels: [],
          unmergedTypes: [],
          objectConstraints: null,
          isNullable: false,
          description: null,
          isEmptyObject: false,
          nestedName: null,
          hasArraySuffix: false,
          namingOverrides: [],
        },
      },
      ['types'],
      modelsByName,
      defaultCasing,
    );
    expect(map === null ? '' : await formatTypeModule(map)).toContain(
      'RecordSearchResponse: TypeAlias = Dict[str, object]\n',
    );
    expect(
      modelFileService.buildResponseModule(retrieve, ['types'], modelsByName, defaultCasing),
    ).toBeNull();
    expect(
      modelFileService.buildResponseModule(
        { ...search, responseType: unknownType, responseTypeName: 'X' },
        ['types'],
        modelsByName,
        defaultCasing,
      ),
    ).toBeNull();
  });
});
