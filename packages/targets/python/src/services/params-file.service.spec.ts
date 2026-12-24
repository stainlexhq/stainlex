import { type IMethodModel, type ISdkModel, TypeReferenceKind } from '@stainlex/sdk-model';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import {
  buildAliasModels,
  createTestTypesServices,
  formatTypeModule,
  toModelReference,
  withPythonPackage,
} from './python-fixture.spec-support.js';

const { modelFileService, paramsFileService, pythonLayoutService } = createTestTypesServices();

/** Finds one method of a fixture model. */
function requireMethod(model: ISdkModel, resourceName: string, methodName: string): IMethodModel {
  const method = model.resources
    .find(({ name }) => name === resourceName)
    ?.methods.find(({ name }) => name === methodName);
  if (method === undefined) {
    throw new Error(`no method ${resourceName}.${methodName}`);
  }
  return method;
}

/** Builds and formats one method's params module. */
async function writeParamsModule(model: ISdkModel, method: IMethodModel): Promise<string> {
  return formatTypeModule(
    paramsFileService.buildParamsModule(method, ['types'], {
      modelsByName: modelFileService.mapModelsByName(model),
      casing: model.casing,
      sortsRequestFields: true,
    }),
  );
}

describe('ParamsFileService (M5a task 409)', () => {
  let serialisation: ISdkModel;
  let pagination: ISdkModel;
  let streaming: ISdkModel;

  beforeAll(async () => {
    [serialisation, pagination, streaming] = await Promise.all([
      buildConformanceFixtureModel('serialisation'),
      buildConformanceFixtureModel('pagination'),
      buildConformanceFixtureModel('streaming'),
    ]);
  });

  it('writes a query params TypedDict: a list of strings, an inline object, a date-time, a nullable', async () => {
    const content = await writeParamsModule(
      serialisation,
      requireMethod(serialisation, 'items', 'list'),
    );

    expect(content).toContain('ids: SequenceNotStr[str]\n');
    expect(content).toContain('filter: ItemListParamsFilter\n');
    expect(content).toContain(
      'since: Annotated[Union[str, datetime], PropertyInfo(format="iso8601")]\n',
    );
    expect(content).toContain('cursor: Optional[str]\n');
    expect(content).toMatchSnapshot('serialisation types/item_list_params.py');
  });

  it('writes an aliased field: a header param Python casing renames is sent under its wire name', async () => {
    const content = await writeParamsModule(
      serialisation,
      requireMethod(serialisation, 'items', 'trace'),
    );

    expect(content).toContain('x_trace_id: Annotated[str, PropertyInfo(alias="x-trace-id")]\n');
    expect(content).toMatchSnapshot('serialisation types/item_trace_params.py');
  });

  it('writes a required param key as Required[...]', async () => {
    const content = await writeParamsModule(
      streaming,
      requireMethod(streaming, 'messages', 'create'),
    );

    expect(content).toContain('    model: Required[str]\n');
  });

  it('writes the four-part streaming split (A types/completion_create_params.py:26-136@40155da)', async () => {
    const content = await writeParamsModule(
      streaming,
      requireMethod(streaming, 'messages', 'create'),
    );

    expect(content).toContain(
      'class MessageCreateParamsBase(TypedDict, total=False):\n    model: Required[str]\n',
    );
    expect(content).toContain(
      'class MessageCreateParamsNonStreaming(MessageCreateParamsBase, total=False):\n    stream: Literal[False]\n',
    );
    expect(content).toContain(
      'class MessageCreateParamsStreaming(MessageCreateParamsBase):\n    stream: Required[Literal[True]]\n',
    );
    expect(
      content.endsWith(
        'MessageCreateParams = Union[MessageCreateParamsNonStreaming, MessageCreateParamsStreaming]\n',
      ),
    ).toBe(true);
    expect(content).toContain(
      '__all__ = ["MessageCreateParamsBase", "MessageCreateParamsNonStreaming", "MessageCreateParamsStreaming"]',
    );
    expect(content).toMatchSnapshot('streaming types/message_create_params.py');
  });

  it('writes the param docstrings, the discriminator in both classes and none on the params class (task 432; A types/message_create_params.py:317-330@40155da, I types/reranking_create_params.py:13@12b6674)', async () => {
    const method = requireMethod(streaming, 'messages', 'create');
    const described: IMethodModel = {
      ...method,
      parameters: method.parameters.map((parameter) => ({
        ...parameter,
        description: `The ${parameter.name} param.`,
      })),
    };
    const content = await writeParamsModule(streaming, described);

    expect(content).toContain(
      'class MessageCreateParamsBase(TypedDict, total=False):\n    model: Required[str]\n    """The model param."""\n',
    );
    expect(content).toContain('    stream: Literal[False]\n    """The stream param."""\n');
    expect(content).toContain('    stream: Required[Literal[True]]\n    """The stream param."""\n');
  });

  it('writes the cursor params of a paginated list (pagination fixture)', async () => {
    const content = await writeParamsModule(pagination, requireMethod(pagination, 'cards', 'list'));

    expect(content).toContain('class CardListParams(TypedDict, total=False):');
    expect(content).toMatchSnapshot('pagination types/card_list_params.py');
  });

  it('writes one module per method with params, in resource order, none for a method without', () => {
    const resources = pythonLayoutService.listWrittenResources(
      withPythonPackage(pagination, 'conformance_pagination'),
    );
    const modules = paramsFileService.buildParamsModules(resources, {
      modelsByName: modelFileService.mapModelsByName(pagination),
      casing: pagination.casing,
      sortsRequestFields: true,
    });

    expect(modules.map(({ modulePath }) => modulePath.join('/'))).toEqual([
      'types/card_list_params',
      'types/account_list_params',
      'types/transfer_list_params',
      'types/payout_list_params',
      'types/invoice_list_params',
      'types/charge_search_params',
      'types/refund_list_params',
    ]);
  });

  it('refuses an x-stainless-const param, whose Python form no SDK shows', () => {
    expect(() =>
      paramsFileService.buildParamsModule(
        requireMethod(serialisation, 'items', 'issue'),
        ['types'],
        {
          modelsByName: modelFileService.mapModelsByName(serialisation),
          casing: serialisation.casing,
          sortsRequestFields: true,
        },
      ),
    ).toThrow(UnwritableSdkModelException);
  });
  it('writes a list param of a scalar alias model as List[...] and of an object model as Iterable[...] (A types/completion_create_params.py:100, message_create_params.py:45@40155da); a closed enum is named itself, having no twin (task 481)', async () => {
    const [item] = serialisation.models;
    const list = requireMethod(serialisation, 'items', 'list');
    const [ids] = list.parameters;
    if (item === undefined || ids === undefined) {
      throw new Error('serialisation declares Item and items.list has ids');
    }
    const models = [...buildAliasModels(item), { ...item, name: 'Circle' }];
    const toList = (name: string, modelName: string): IMethodModel['parameters'][number] => ({
      ...ids,
      name,
      wireName: name,
      type: {
        kind: TypeReferenceKind.array,
        items: toModelReference(modelName),
        minItems: null,
        maxItems: null,
        isNullable: false,
        namingOverrides: [],
      },
    });
    const method = {
      ...list,
      parameters: [toList('statuses', 'Status'), toList('circles', 'Circle')],
    };
    const content = await formatTypeModule(
      paramsFileService.buildParamsModule(method, ['types'], {
        modelsByName: modelFileService.mapModelsByName({ ...serialisation, models }),
        casing: serialisation.casing,
        sortsRequestFields: true,
      }),
    );

    expect(content).toContain('    statuses: List[Status]\n');
    expect(content).toContain('from .status import Status\n');
    expect(content).toContain('    circles: Iterable[CircleParam]\n');
  });
});
