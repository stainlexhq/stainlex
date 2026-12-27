import {
  HttpMethod,
  type IPrimitiveTypeReference,
  type ISdkModel,
  PrimitiveKind,
  ResponseKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import {
  createTestResourceFileService,
  createTestTypesServices,
  withPythonPackage,
} from './python-fixture.spec-support.js';
import { RuffFormatter } from './ruff.formatter.js';

const resourceFileService = createTestResourceFileService();
const { modelFileService, pythonLayoutService } = createTestTypesServices();
const formatter = new RuffFormatter();

/** A schema-less value, what the SDK model reads `{}` as. */
const unknownType: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.unknown,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/**
 * Finds a resource of a model, its methods reduced to the named ones when any are given.
 */
function requireResource(
  model: ISdkModel,
  resourceName: string,
  methodNames: readonly string[] = [],
): IPythonResourceLocation {
  const location = pythonLayoutService
    .listWrittenResources(model)
    .find(({ resource }) => resource.name === resourceName);
  if (location === undefined) {
    throw new Error(`no resource ${resourceName}`);
  }
  const methods = location.resource.methods.filter(
    ({ name }) => methodNames.length === 0 || methodNames.includes(name),
  );
  return { ...location, resource: { ...location.resource, methods } };
}

/** Builds and formats one resource module as the writer does, without the header. */
async function writeResource(model: ISdkModel, location: IPythonResourceLocation): Promise<string> {
  const file: IOutputFile = resourceFileService.buildResourceFile(
    model,
    location,
    modelFileService.mapModelsByName(model),
  );
  return (await formatter.format(file)).content;
}

/** Says why writing a resource throws. */
function describeRefusal(model: ISdkModel, location: IPythonResourceLocation): string {
  try {
    resourceFileService.buildResourceFile(model, location, modelFileService.mapModelsByName(model));
  } catch (error) {
    if (error instanceof UnwritableSdkModelException) {
      return `${error.subject}: ${error.reason}`;
    }
    throw error;
  }
  return 'written';
}

describe('ResourceFileService (M5a task 410)', () => {
  let clientCore: ISdkModel;
  let streaming: ISdkModel;
  let serialisation: ISdkModel;
  let basic: ISdkModel;
  let pagination: ISdkModel;

  beforeAll(async () => {
    const [clientCoreModel, streamingModel, serialisationModel, basicModel, paginationModel] =
      await Promise.all([
        buildConformanceFixtureModel('client-core'),
        buildConformanceFixtureModel('streaming'),
        buildConformanceFixtureModel('serialisation'),
        buildConformanceFixtureModel('basic'),
        buildConformanceFixtureModel('pagination'),
      ]);
    clientCore = withPythonPackage(clientCoreModel, 'acme');
    streaming = withPythonPackage(streamingModel, 'conformance');
    serialisation = withPythonPackage(serialisationModel, 'conformance');
    basic = withPythonPackage(basicModel, 'conformance');
    pagination = withPythonPackage(paginationModel, 'conformance');
  });

  it('writes cards.py of client-core: sync and async classes, path guard, path_template, a JSON body, the wrappers', async () => {
    const content = await writeResource(
      clientCore,
      requireResource(clientCore, 'cards', ['retrieve', 'create']),
    );

    expect(content).toContain(
      '        if not card_id:\n            raise ValueError(f"Expected a non-empty value for `card_id` but received {card_id!r}")\n',
    );
    expect(content).toContain('path_template("/cards/{card_id}", card_id=card_id),');
    expect(content).toContain(
      'body=maybe_transform({"name": name}, card_create_params.CardCreateParams),',
    );
    expect(content).toContain(
      'body=await async_maybe_transform({"name": name}, card_create_params.CardCreateParams),',
    );
    expect(content).toContain('__all__ = ["CardsResource", "AsyncCardsResource"]\n');
    expect(content).toContain('class AsyncCardsResourceWithStreamingResponse:\n');
    expect(content).toMatchSnapshot('client-core resources/cards.py');
  });

  it('writes the resource default header into every method, under the call own, and the method timeout (task 435)', async () => {
    const content = await writeResource(
      clientCore,
      requireResource(clientCore, 'cards', ['retrieve', 'export']),
    );
    const headerLine = '        extra_headers = {"X-Cards": "1", **(extra_headers or {})}\n';

    expect(content.split(headerLine)).toHaveLength(5);
    expect(content).toContain(`{card_id!r}")\n${headerLine}        return self._get(\n`);
    const timeoutLines =
      '        if not is_given(timeout) and self._client.timeout == DEFAULT_TIMEOUT:\n            timeout = 2\n';
    expect(content).toContain(`${timeoutLines}${headerLine}        return await self._get(\n`);
    expect(content).toContain('from .._constants import DEFAULT_TIMEOUT\n');
    expect(content).toMatch(/from \.\._utils import [^\n]*is_given/);
  });

  it('writes the resource default header into a streaming implementation too (task 435)', async () => {
    const location = requireResource(streaming, 'messages');
    const content = await writeResource(streaming, {
      ...location,
      resource: { ...location.resource, defaultHeaders: [{ name: 'X-Beta', value: 'b' }] },
    });

    expect(
      content.split(
        '        extra_headers = {"X-Beta": "b", **(extra_headers or {})}\n        return ',
      ),
    ).toHaveLength(3);
  });

  it('writes a list response as its alias, H workspaces.py:54,298,334 shows, and a schema-less one as object, H webhooks.py:108,135 shows (task 436)', async () => {
    const location = requireResource(clientCore, 'cards', ['list']);
    const [list] = location.resource.methods;
    if (list === undefined) {
      throw new Error('cards has list');
    }
    const listed = await writeResource(clientCore, location);
    const schemaless = await writeResource(clientCore, {
      ...location,
      resource: {
        ...location.resource,
        methods: [
          { ...list, responseType: { ...unknownType }, responseTypeName: 'CardListResponse' },
        ],
      },
    });

    expect(listed).toContain('from ..types.card_list_response import CardListResponse\n');
    expect(listed).toContain('    ) -> CardListResponse:\n');
    expect(listed).toContain('            cast_to=CardListResponse,\n');
    expect(schemaless).toContain('    ) -> object:\n');
    expect(schemaless).toContain('            cast_to=object,\n');
    expect(schemaless).not.toContain('card_list_response');
  });

  it('refuses what no pinned SDK shows: an integer, a nullable list or a list of integers; writes a list of strings (lumaai concept_list_response.py:8@6360134) and a map of integers (task 520-P-init, UNCONFIRMED)', () => {
    const location = requireResource(clientCore, 'cards', ['list']);
    const [list] = location.resource.methods;
    if (list?.responseType?.kind !== TypeReferenceKind.array) {
      throw new Error('cards.list returns a list');
    }
    const withResponse = (responseType: TypeReference): IPythonResourceLocation => ({
      ...location,
      resource: { ...location.resource, methods: [{ ...list, responseType }] },
    });

    expect(
      describeRefusal(
        clientCore,
        withResponse({ ...unknownType, primitive: PrimitiveKind.integer }),
      ),
    ).toBe('method list: a response that is not a declared model');
    expect(
      describeRefusal(
        clientCore,
        withResponse({
          kind: TypeReferenceKind.object,
          properties: [],
          additionalProperties: { ...unknownType, primitive: PrimitiveKind.integer },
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
        }),
      ),
    ).toBe('written');
    expect(
      describeRefusal(clientCore, withResponse({ ...list.responseType, isNullable: true })),
    ).toBe('method list: a response that is not a declared model');
    const listType = list.responseType;
    const listOf = (items: TypeReference): TypeReference => ({ ...listType, items });
    expect(
      describeRefusal(
        clientCore,
        withResponse(listOf({ ...unknownType, primitive: PrimitiveKind.string })),
      ),
    ).toBe('written');
    expect(
      describeRefusal(
        clientCore,
        withResponse(listOf({ ...unknownType, primitive: PrimitiveKind.integer })),
      ),
    ).toBe('method list: a response that is not a declared model');
  });

  it('writes a plain string response as str (P files.py:339,363@5e36cd3) and one with no content as None with cast_to=NoneType and Accept */* (lumaai generations.py:216,228,237@6360134) (task 436)', async () => {
    const location = requireResource(clientCore, 'cards', ['list']);
    const [list] = location.resource.methods;
    if (list === undefined) {
      throw new Error('cards has list');
    }
    const withMethod = (method: typeof list): IPythonResourceLocation => ({
      ...location,
      resource: { ...location.resource, methods: [method] },
    });
    const text = await writeResource(
      clientCore,
      withMethod({ ...list, responseType: { ...unknownType, primitive: PrimitiveKind.string } }),
    );
    const empty = await writeResource(
      clientCore,
      withMethod({
        ...list,
        responseType: null,
        responseTypeName: null,
        responseMediaType: null,
        responseKind: ResponseKind.none,
      }),
    );
    const scim = await writeResource(
      clientCore,
      withMethod({ ...list, responseMediaType: 'application/scim+json' }),
    );
    const notAMediaType = await writeResource(
      clientCore,
      withMethod({ ...list, responseMediaType: 'string', responseKind: ResponseKind.binary }),
    );

    expect(notAMediaType).toContain('"Accept": "*/*"');
    expect(scim).toContain('"Accept": "application/scim+json"');
    expect(text).toContain('    ) -> str:\n');
    expect(text).toContain('            cast_to=str,\n');
    expect(text).not.toContain('"Accept"');
    expect(empty).toContain('    ) -> None:\n');
    expect(empty).toContain('            cast_to=NoneType,\n');
    expect(empty).toContain('        extra_headers = {"Accept": "*/*", **(extra_headers or {})}\n');
    expect(empty).toMatch(/from \.\._types import [^\n]*NoneType/);
  });

  it('writes the stream overload trio and the @required_args implementation on streaming (A completions.py:48-410)', async () => {
    const content = await writeResource(streaming, requireResource(streaming, 'messages'));

    expect(content.match(/ {4}@overload\n {4}def create\(/g)).toHaveLength(3);
    expect(content.match(/ {4}@overload\n {4}async def create\(/g)).toHaveLength(3);
    expect(content).toContain('        stream: Literal[False] | Omit = omit,\n');
    expect(content).toContain('    ) -> Stream[MessageEvent]: ...\n');
    expect(content).toContain('    ) -> Message | AsyncStream[MessageEvent]:\n');
    expect(content).toContain('    @required_args(["model"], ["model", "stream"])\n');
    expect(content).toContain('        stream: Literal[False] | Literal[True] | Omit = omit,\n');
    expect(content).toContain('            stream=stream or False,\n');
    expect(content).toContain('            stream_cls=AsyncStream[MessageEvent],\n');
    expect(content).toMatchSnapshot('streaming resources/messages.py');
  });

  it('writes the docstring on each stream overload before its ..., in its own argument order, and none on the @required_args implementation (A completions.py:69-152,175-258,367-386@40155da; task 432-M)', async () => {
    const location = requireResource(streaming, 'messages');
    const [create, ...others] = location.resource.methods;
    if (create === undefined) {
      throw new Error('messages has create');
    }
    const documented = {
      ...create,
      description: 'Create a Message.',
      // An optional argument declared before the discriminator, which the later overloads move
      // the discriminator in front of.
      parameters: create.parameters.flatMap((parameter) => [
        ...(parameter.name === 'stream'
          ? [{ ...parameter, name: 'metadata', wireName: 'metadata', description: 'The metadata.' }]
          : []),
        { ...parameter, description: `The ${parameter.name}.` },
      ]),
    };
    const content = await writeResource(streaming, {
      ...location,
      resource: { ...location.resource, methods: [documented, ...others] },
    });
    const sync = content.slice(0, content.indexOf('class AsyncMessagesResource'));
    const docstrings = sync.split('        """\n        Create a Message.\n').slice(1);
    const toEntryNames = (docstring: string): string[] =>
      (docstring.split('        """')[0] ?? '')
        .split('\n')
        .filter((line) => /^ {10}\w+:/.test(line))
        .map((line) => line.trim().split(':')[0] ?? '');

    expect(docstrings).toHaveLength(3);
    expect(docstrings.map((docstring) => docstring.includes('        """\n        ...\n'))).toEqual(
      [true, true, true],
    );
    expect(docstrings.map(toEntryNames)).toEqual([
      ['model', 'metadata', 'stream', 'extra_headers', 'extra_query', 'extra_body', 'timeout'],
      ['model', 'stream', 'metadata', 'extra_headers', 'extra_query', 'extra_body', 'timeout'],
      ['model', 'stream', 'metadata', 'extra_headers', 'extra_query', 'extra_body', 'timeout'],
    ]);
    expect(sync).toContain(') -> Message | Stream[MessageEvent]:\n        return self._post(');
  });

  it('types query arguments as arguments: a bare date-time union, an inline object through its params module', async () => {
    const content = await writeResource(
      serialisation,
      requireResource(serialisation, 'items', ['list']),
    );

    expect(content).toContain('        since: Union[str, datetime] | Omit = omit,\n');
    expect(content).toContain(
      '        filter: item_list_params.ItemListParamsFilter | Omit = omit,\n',
    );
    expect(content).toContain('        cursor: Optional[str] | Omit = omit,\n');
    expect(content).toContain('                query=maybe_transform(\n');
    expect(content).toContain('from ..types import item_list_params\n');
  });

  it('writes a paginated GET as A models.py:89-152 shows: the page class, _get_api_list with page= and model=, the async twin a plain def returning AsyncPaginator', async () => {
    const content = await writeResource(basic, requireResource(basic, 'accounts', ['list']));

    expect(content).toContain('from ..pagination import SyncCursorPage, AsyncCursorPage\n');
    expect(content).toContain('from .._base_client import AsyncPaginator, make_request_options\n');
    expect(content).toContain(
      '    ) -> SyncCursorPage[Account]:\n        return self._get_api_list(\n',
    );
    expect(content).toContain(
      '    ) -> AsyncPaginator[Account, AsyncCursorPage[Account]]:\n        return self._get_api_list(\n',
    );
    expect(content).toContain('            page=SyncCursorPage[Account],\n');
    expect(content).toContain('            page=AsyncCursorPage[Account],\n');
    expect(content).toContain('            model=Account,\n        )\n');
    expect(content).not.toContain('async def list(');
    expect(content).not.toContain('async_maybe_transform');
    expect(content).not.toContain('cast_to=');
    expect(content).toMatchSnapshot('basic resources/accounts.py');
  });

  it('writes a paginated POST as H peers.py:154-173 shows: body= before options=, then method="post"', async () => {
    const content = await writeResource(
      pagination,
      requireResource(pagination, 'charges', ['search']),
    );

    expect(content).toContain(
      '            page=SyncSearchPage[Charge],\n            body=maybe_transform({"cursor": cursor, "status": status}, charge_search_params.ChargeSearchParams),\n',
    );
    expect(content).toContain('            model=Charge,\n            method="post",\n        )\n');
  });

  it('writes the method of a refused scheme, which the scheme alone refuses, and refuses a paginated verb no pinned SDK shows', () => {
    expect(describeRefusal(pagination, requireResource(pagination, 'payouts'))).toBe('written');

    const location = requireResource(pagination, 'accounts', ['list']);
    const [list] = location.resource.methods;
    if (list === undefined) {
      throw new Error('accounts has list');
    }
    const put = {
      ...location,
      resource: { ...location.resource, methods: [{ ...list, httpMethod: HttpMethod.put }] },
    };

    expect(describeRefusal(pagination, put)).toBe(
      'method list: a paginated PUT, which no pinned Python SDK shows',
    );
  });

  it('writes resources/__init__.py: six classes per resource', async () => {
    const resources = pythonLayoutService.listWrittenResources(streaming);
    const full = (
      await formatter.format({
        path: 'resources/__init__.py',
        content: resourceFileService.buildResourcesIndex(streaming, resources),
      })
    ).content;

    expect(full).toContain('    "MessagesResource",\n    "AsyncMessagesResource",\n');
    expect(full).toContain('    "AsyncBatchesResourceWithStreamingResponse",\n]');
    expect(full).toMatchSnapshot('streaming resources/__init__.py');
  });
});
