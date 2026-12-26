import { fileURLToPath } from 'node:url';

import {
  type IMethodModel,
  type ISdkModel,
  ModelNamingService,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { GoNamingService, SurfaceSelectionService } from '@stainlex/target-go/naming';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import { CliHandlerKind } from '../enums/cli-handler-kind.enum.js';
import type { ICliCommandLeaf } from '../interfaces/i-cli-command-leaf.js';
import type { ICliFlag } from '../interfaces/i-cli-flag.js';
import { CliCommandTreeService } from './cli-command-tree.service.js';
import { CliFlagMapper } from './cli-flag-mapper.service.js';

/** The flag fixture: each kind of parameter a request flag is written for. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/cli-flags/', import.meta.url),
);
const modelNamingService = new ModelNamingService();
const mapper = new CliFlagMapper(modelNamingService);
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go', 'cli']);
});

/** Finds one command of the `orders` group. */
function findLeaf(name: string): ICliCommandLeaf {
  const tree = new CliCommandTreeService(new GoNamingService(modelNamingService)).buildTree(
    model,
    new SurfaceSelectionService().resolveNamingContext(model),
  );
  const leaf = tree.groups[0]?.leaves.find((candidate) => candidate.name === name);
  if (leaf === undefined) {
    throw new Error(`the fixture has no command ${name}`);
  }
  return leaf;
}

/** The flags of one command. */
const mapFlags = (name: string): readonly ICliFlag[] => mapper.mapFlags(findLeaf(name), model);

/** One flag of a command, by its name. */
function findFlag(command: string, name: string): ICliFlag {
  const flag = mapFlags(command).find((candidate) => candidate.name === name);
  if (flag === undefined) {
    throw new Error(`${command} has no flag --${name}`);
  }
  return flag;
}

/** Each flag's name and Go type. */
const toTypes = (flags: ReadonlyArray<Pick<ICliFlag, 'goType' | 'name'>>): Record<string, string> =>
  Object.fromEntries(flags.map(({ goType, name }) => [name, goType]));

describe('CliFlagMapper (M10 task 807)', () => {
  it('lists the values the spec allows, and marks a field its object requires (ruling R82)', () => {
    expect(findFlag('create', 'status').allowedValues).toEqual(['open', 'closed']);
    expect(findFlag('create', 'zone').allowedValues).toEqual([]);
    expect(findFlag('create', 'kind').allowedValues).toEqual([]);
    expect(
      findFlag('create', 'address')
        .innerFlags.filter(({ isRequired }) => isRequired)
        .map(({ name }) => name),
    ).toEqual(['address.city']);
    expect(findFlag('upload', 'colors').allowedValues).toEqual(['red', 'blue']);
    expect(findFlag('upload', 'size').allowedValues).toEqual(['open', 'closed', 'small']);
    // It takes any text, so a list would be wrong.
    expect(findFlag('upload', 'model').allowedValues).toEqual([]);
  });

  it('routes path, query, header and body flags to their locations', () => {
    const { body, header, path, query } = CliFlagLocation;

    expect(findFlag('create', 'store-id')).toMatchObject({ location: path, wireName: 'store_id' });
    expect(findFlag('create', 'dry-run')).toMatchObject({ location: query, wireName: 'dry_run' });
    expect(findFlag('create', 'x-request-tag')).toMatchObject({
      location: header,
      wireName: 'X-Request-Tag',
    });
    expect(findFlag('create', 'zone')).toMatchObject({ location: body, wireName: 'zone' });
  });

  it('sends a body that is no object as the whole body', () => {
    expect(mapFlags('replace')).toEqual([
      expect.objectContaining({
        name: 'body',
        location: CliFlagLocation.bodyRoot,
        goType: '[]map[string]any',
        isRequired: true,
        innerFlags: [
          expect.objectContaining({ name: 'body.text', goType: 'string', wireName: 'text' }),
          expect.objectContaining({ name: 'body.color' }),
        ],
      }),
    ]);
  });

  it('orders flags as the shared property order', () => {
    const names = mapFlags('create').map(({ name }) => name);

    expect(names.slice(0, 3)).toEqual(['store-id', 'created-after', 'dry-run']);
    expect(names.slice(3, 8)).toEqual(['token', 'address', 'kind', 'zone', 'document']);
    expect(names.at(-1)).toBe('x-request-tag');
  });

  it('gives each schema its Go flag type, a pointer only for a nullable scalar', () => {
    expect(toTypes(mapFlags('create'))).toMatchObject({
      'store-id': 'string',
      'created-after': 'requestflag.DateTimeValue',
      'dry-run': 'bool',
      address: 'map[string]any',
      document: 'any',
      extra: 'any',
      gift: '*bool',
      labels: '[]map[string]any',
      metadata: 'map[string]any',
      note: '*string',
      quantity: 'int64',
      reference: 'any',
      scores: '[]any',
      'ship-at': 'requestflag.TimeValue',
      'ship-on': 'requestflag.DateValue',
      status: 'string',
      tags: '[]string',
      weight: 'requestflag.NumberValue',
    });
  });

  it('marks what the request requires, and documents each flag', () => {
    const required = mapFlags('create').filter(({ isRequired }) => isRequired);

    expect(required.map(({ name }) => name)).toEqual([
      'store-id',
      'token',
      'address',
      'kind',
      'zone',
    ]);
    expect(findFlag('create', 'store-id').usage).toBe('The store.');
    expect(findFlag('create', 'zone').usage).toBe('The body parameter zone');
  });

  it('marks a deprecated flag and a deprecated field of an object, with the message the spec gives (P1)', () => {
    expect(findFlag('create', 'dry-run').usage).toBe(
      "(deprecated: Use 'zone' instead.) The query parameter dry_run",
    );
    expect(findFlag('create', 'note').usage).toBe('(deprecated) A note to the driver.');
    expect(
      findFlag('create', 'address').innerFlags.find(({ name }) => name === 'address.street')?.usage,
    ).toBe('(deprecated: Use line 1.) The field street of --address');
  });

  it('marks a binary string FileInput', () => {
    expect(findFlag('upload', 'file')).toMatchObject({ goType: 'string', isFileInput: true });
    expect(findFlag('upload', 'pages')).toMatchObject({ goType: '[]string', isFileInput: true });
    expect(findFlag('upload', 'purpose').isFileInput).toBe(false);
    expect(findFlag('import', 'body')).toMatchObject({
      goType: 'string',
      isFileInput: true,
      location: CliFlagLocation.bodyRoot,
    });
  });

  it('adds inner flags for one object level', () => {
    expect(toTypes(findFlag('create', 'address').innerFlags)).toEqual({
      'address.city': 'string',
      'address.geo': 'map[string]any',
      'address.post-code': '*string',
      'address.street': 'string',
    });
    expect(findFlag('create', 'address').innerFlags[2]?.wireName).toBe('postCode');
    expect(findFlag('create', 'labels').innerFlags.map(({ name }) => name)).toEqual([
      'labels.text',
      'labels.color',
    ]);
    expect(findFlag('create', 'metadata').innerFlags).toEqual([]);
  });

  it('omits the flag of a property the Go SDK skips', () => {
    const names = mapFlags('create').map(({ name }) => name);

    expect(names).not.toContain('secret');
    expect(names).not.toContain('x-internal');
    expect(findFlag('create', 'address').innerFlags.map(({ name }) => name)).not.toContain(
      'address.hidden',
    );
  });

  it('omits what the server sets and what the client or the SDK sends itself', () => {
    expect(mapFlags('create').map(({ name }) => name)).not.toContain('x-client-version');
    expect(findFlag('create', 'address').innerFlags.map(({ name }) => name)).not.toContain(
      'address.checked',
    );
    expect(mapFlags('events').map(({ name }) => name)).toEqual(['text']);
  });

  it('sends a constant the Go SDK fills in, which the empty params would leave out', () => {
    expect(findFlag('create', 'kind')).toMatchObject({ constantValue: 'order', isRequired: true });
    expect(findFlag('create', 'zone').constantValue).toBeNull();
  });

  it('takes a parameter the API reads as JSON text as that text', () => {
    const leaf = findLeaf('create');
    const parameters = leaf.method.parameters.map((parameter) =>
      parameter.wireName === 'dry_run'
        ? { ...parameter, contentMediaType: 'application/json' }
        : parameter,
    );
    const flags = mapper.mapFlags({ ...leaf, method: { ...leaf.method, parameters } }, model);

    expect(flags.find(({ name }) => name === 'dry-run')).toMatchObject({
      goType: 'string',
      usage:
        "(deprecated: Use 'zone' instead.) The query parameter dry_run (application/json text)",
    });
  });

  it('names a list of files by their paths, and says whether the list may be null', () => {
    const leaf = findLeaf('create');
    const parameter = leaf.method.parameters.find(({ wireName }) => wireName === 'zone');
    if (parameter === undefined) {
      throw new Error('create has no parameter zone');
    }
    const file = {
      kind: TypeReferenceKind.primitive,
      primitive: PrimitiveKind.file,
      format: null,
      constraints: null,
      isNullable: true,
      isRecursionCut: false,
    } as const;
    const files = {
      kind: TypeReferenceKind.array,
      items: file,
      minItems: null,
      maxItems: null,
      isNullable: false,
      namingOverrides: [],
    } as const;
    const mapType = (type: TypeReference): ICliFlag | undefined =>
      mapper.mapFlags(
        { ...leaf, method: { ...leaf.method, parameters: [{ ...parameter, type }] } },
        model,
      )[0];

    expect(mapType(files)).toMatchObject({
      goType: '[]string',
      isFileInput: true,
      isNullableList: false,
    });
    expect(mapType({ ...files, isNullable: true })).toMatchObject({ isNullableList: true });
    expect(mapType(file)).toMatchObject({ goType: '*string', isNullableList: false });
  });

  it('gives a model the body composes its own flags', () => {
    const leaf = findLeaf('events');
    const [label] = model.models.filter(({ name }) => name === 'Label');
    const composed = { kind: TypeReferenceKind.model, name: 'Label', isNullable: false } as const;
    const method = {
      ...leaf.method,
      paramsComposedModels: [{ ...composed, isEmptyObject: false }],
    };

    expect(label?.properties).toHaveLength(2);
    expect(mapper.mapFlags({ ...leaf, method }, model)).toMatchObject([
      { name: 'text', location: CliFlagLocation.body },
      { name: 'color', location: CliFlagLocation.body, isRequired: false },
    ]);
  });

  it('carries the data aliases of a field, top-level or nested', () => {
    const address = findFlag('create', 'address');

    expect(address.dataAliases).toEqual(['destination']);
    expect(address.innerFlags.find(({ name }) => name === 'address.street')?.dataAliases).toEqual([
      'line1',
      'streetName',
    ]);
  });

  it('spells a flag as custom_casings spells its words', () => {
    expect(findFlag('create', 'openapi-url').wireName).toBe('open_api_url');
  });

  it('keeps every flag name of a command apart (UNCONFIRMED, U-12)', () => {
    const names = mapFlags('update').map(({ name, wireName }) => `${name}=${wireName}`);

    expect(names).toEqual([
      'id=id',
      'query-id=id',
      'query-help=help',
      'body-id=id',
      '$=$',
      'foo-bar=fooBar',
      'body-foo-bar=foo_bar',
      '名前=名前',
    ]);
  });

  it('never gives a parameter the name of a credential flag, and lets it hide any other global (R46)', () => {
    const leaf = findLeaf('update');
    const rename = (wireName: string, name: string): string[] => {
      const parameters = leaf.method.parameters.map((parameter) =>
        parameter.wireName === wireName ? { ...parameter, name } : parameter,
      );
      return mapper
        .mapFlags({ ...leaf, method: { ...leaf.method, parameters } }, model)
        .map(({ name: flagName }) => flagName);
    };

    expect(rename('fooBar', 'apiKey')).toContain('body-api-key');
    expect(rename('fooBar', 'apiKey')).not.toContain('api-key');
    expect(rename('fooBar', 'format')).toContain('format');
  });

  it('gives a shared name to the header before the body, whatever their order', () => {
    const leaf = findLeaf('create');
    const parameters = leaf.method.parameters.map((parameter) =>
      parameter.wireName === 'zone' ? { ...parameter, name: 'x_request_tag' } : parameter,
    );
    const flags = mapper.mapFlags({ ...leaf, method: { ...leaf.method, parameters } }, model);

    expect(flags.find(({ wireName }) => wireName === 'zone')?.name).toBe('body-x-request-tag');
    expect(flags.find(({ wireName }) => wireName === 'X-Request-Tag')?.name).toBe('x-request-tag');
  });

  it('keeps a parameter off the names of the command’s own flags', () => {
    const leaf = findLeaf('update');
    const withOutput: IMethodModel = {
      ...leaf.method,
      parameters: leaf.method.parameters.map((parameter) =>
        parameter.wireName === 'help'
          ? { ...parameter, name: 'max_items', wireName: 'max_items' }
          : { ...parameter, name: parameter.name === 'fooBar' ? 'output' : parameter.name },
      ),
    };
    const mapNames = (handlerKind: CliHandlerKind): string[] =>
      mapper.mapFlags({ ...leaf, method: withOutput, handlerKind }, model).map(({ name }) => name);

    expect(mapNames(CliHandlerKind.plain)).toEqual(expect.arrayContaining(['max-items', 'output']));
    expect(mapNames(CliHandlerKind.paginated)).toContain('query-max-items');
    expect(mapNames(CliHandlerKind.binaryResponse)).toContain('body-output');
  });
});
