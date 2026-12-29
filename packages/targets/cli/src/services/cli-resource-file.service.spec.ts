import { fileURLToPath } from 'node:url';

import {
  CliOutputFormat,
  HttpMethod,
  type IMethodModel,
  type ISdkModel,
  ModelNamingService,
  PrimitiveKind,
  ResponseKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { GoNamingService, GoSurface } from '@stainlex/target-go/naming';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import {
  buildCliWriteContext,
  withPetstoreCliModule,
} from '../test-support/cli-write-context.spec-support.js';
import { CliCommandRenderer } from './cli-command-renderer.service.js';
import { CliFlagMapper } from './cli-flag-mapper.service.js';
import { CliHandlerRenderer } from './cli-handler-renderer.service.js';
import { CliResourceFileService } from './cli-resource-file.service.js';

/** A fixture under `test/fixtures/`. */
const toFixturePath = (name: string): string =>
  fileURLToPath(new URL(`../../../../../test/fixtures/${name}/`, import.meta.url));
const modelNamingService = new ModelNamingService();
const service = new CliResourceFileService(
  new CliFlagMapper(modelNamingService),
  new CliCommandRenderer(),
  new CliHandlerRenderer(new GoNamingService(modelNamingService)),
);
let petstoreModel: ISdkModel;
let commandsModel: ISdkModel;

beforeAll(async () => {
  petstoreModel = withPetstoreCliModule(
    await buildFixtureModel(toFixturePath('openapi/petstore-v3'), ['go', 'cli'], 'openapi.json'),
  );
  commandsModel = await buildFixtureModel(toFixturePath('cli-commands'), ['go', 'cli']);
});

/** Any value. */
const unknownType: TypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.unknown,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/** A map of any value. */
const mapType: TypeReference = {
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
};

/** The model with its Go SDK on v1. */
function toV1(model: ISdkModel): ISdkModel {
  if (model.goTarget === null) {
    throw new Error('the fixture has no Go target');
  }
  return { ...model, goTarget: { ...model.goTarget, enableV2: false } };
}

/** Writes a model's resource files. */
const writeFiles = (model: ISdkModel): IOutputFile[] =>
  service.buildFiles(buildCliWriteContext(model));

/** One file's content. */
function readFile(model: ISdkModel, name: string): string {
  const file = writeFiles(model).find(({ path }) => path === `pkg/cmd/${name}.go`);
  if (file === undefined) {
    throw new Error(`no file ${name}.go was written`);
  }
  return file.content;
}

describe('CliResourceFileService (M10 task 806)', () => {
  it('writes one file per petstore-v3 resource, in tree order', () => {
    const files = writeFiles(petstoreModel);

    expect(files.map(({ path }) => path)).toEqual([
      'pkg/cmd/pet.go',
      'pkg/cmd/store.go',
      'pkg/cmd/storeorder.go',
      'pkg/cmd/user.go',
    ]);
    expect(files.find(({ path }) => path.endsWith('storeorder.go'))?.content).toMatchSnapshot();
  });

  it('writes the same bytes on a second run, with LF line ends (P3)', () => {
    expect(writeFiles(petstoreModel)).toEqual(writeFiles(petstoreModel));
    expect(writeFiles(petstoreModel).some(({ content }) => content.includes('\r'))).toBe(false);
  });

  it('writes inner flags under the name of their outer flag', () => {
    const file = readFile(commandsModel, 'order');

    expect(file).toContain('var ordersCreate = requestflag.WithInnerFlags(cli.Command{\n');
    expect(file).toContain('\t"address": {\n\t\t&requestflag.InnerFlag[string]{\n');
  });

  it('marks a deprecated command, with the message for the CLI, else the one for every target (P1)', () => {
    const [message, ownMessage, noMessage] = [
      { defaultMessage: 'Use list.', byTarget: [{ target: 'go', message: 'Use List.' }] },
      { defaultMessage: 'Use list.', byTarget: [{ target: 'cli', message: 'Use orders list.' }] },
      { defaultMessage: '', byTarget: [] },
    ].map((deprecation) =>
      readFile(
        {
          ...commandsModel,
          resources: commandsModel.resources.map((resource) => ({
            ...resource,
            methods: resource.methods
              .filter(({ name }) => name === 'retrieve')
              .map((method) => ({ ...method, description: 'Gets an order.', deprecation })),
          })),
        },
        'order',
      ),
    );

    expect(message).toContain('"(deprecated: Use list.) Gets an order."');
    expect(ownMessage).toContain('"(deprecated: Use orders list.) Gets an order."');
    expect(noMessage).toContain('"(deprecated) Gets an order."');
  });

  it('says where the global flag goes that a parameter hides (R46)', () => {
    const file = readFile(commandsModel, 'order');

    expect(file).toContain(
      'After this command, --format sets a parameter of the request. To set the global flag of that name, put it before the resource: acme <flag> orders create',
    );
    expect(file.match(/Description:/gu)).toHaveLength(1);
  });

  it('reads an item’s JSON as its Go surface gives it', () => {
    const v1Model = toV1(commandsModel);

    expect(buildCliWriteContext(v1Model).namingContext.surface).toBe(GoSurface.v1);
    expect(readFile(v1Model, 'order')).toContain('pager.Current().JSON.RawJSON()');
    expect(readFile(commandsModel, 'order')).toContain('pager.Current().RawJSON()');
  });

  it('calls a $client method on the client, in a file no resource has (U-1)', () => {
    const [orders] = commandsModel.resources;
    const methods = orders?.methods.filter(({ name }) => name === 'totals') ?? [];
    const model = { ...commandsModel, client: { ...commandsModel.client, methods } };
    const file = readFile(model, 'client_');

    expect(file).toContain('var clientTotals = cli.Command{');
    expect(file).toContain('client.Totals(ctx, options...)');
  });

  it('prints nothing for a method that answers with nothing', () => {
    const model = {
      ...commandsModel,
      resources: commandsModel.resources.map((resource) => ({
        ...resource,
        methods: resource.methods
          .filter(({ name }) => name === 'retrieve')
          .map((method) => ({ ...method, responseKind: ResponseKind.none, responseType: null })),
      })),
    };

    expect(readFile(model, 'order')).toContain(
      '\treturn client.Orders.Get(ctx, cmd.Value("order-id").(string), options...)\n}',
    );
  });

  it('passes the method’s own format and filter to the display (M10 task 808, U-2)', () => {
    const file = readFile(commandsModel, 'order');

    expect(file).toContain(
      'ShowJSON(gjson.ParseBytes(body), newDisplayOptions(cmd, "yaml", "id"))',
    );
    expect(file).toContain('ShowJSON(gjson.ParseBytes(body), newDisplayOptions(cmd, "", ""))');
  });

  it('gives default_json_get_format to GET commands that answer with JSON, under cli.format', () => {
    const { cliTarget } = commandsModel;
    if (cliTarget === null) {
      throw new Error('the fixture has no targets.cli');
    }
    const model = {
      ...commandsModel,
      cliTarget: { ...cliTarget, defaultJsonGetFormat: CliOutputFormat.jsonl },
    };
    const file = readFile(model, 'order');

    expect(file.match(/newDisplayOptions\(cmd, "jsonl", ""\)/gu)).toHaveLength(3);
    expect(file).toContain('newDisplayOptions(cmd, "yaml", "id")');
    expect(file).toContain('newDisplayOptions(cmd, "", "")');
  });

  it('streams each event as its Go surface gives its JSON (M10 task 814, U-3)', () => {
    const file = readFile(commandsModel, 'message');

    expect(file).toContain(
      '\tstream := client.Messages.NewStreaming(ctx, sdk.MessageNewParams{}, options...)\n\tdefer stream.Close()\n',
    );
    expect(file).toContain('yield(gjson.Parse(stream.Current().RawJSON()), nil)');
    expect(file).toContain('\treturn ShowJSONStream(events, newDisplayOptions(cmd, "", ""))\n');
  });

  it('streams on v1 too, from its JSON metadata, though the v1 Go SDK refuses streams today', () => {
    expect(readFile(toV1(commandsModel), 'message')).toContain(
      'yield(gjson.Parse(stream.Current().JSON.RawJSON()), nil)',
    );
  });

  it('writes a plain text event as JSON text', () => {
    const file = readFile(commandsModel, 'message');

    expect(file).toContain('client.Messages.LogsStreaming(ctx, options...)');
    expect(file).toContain('event, err := json.Marshal(stream.Current())');
    expect(file).toContain('\t"encoding/json"\n');
  });

  it('says that a command always streams, and has no flag for the field that asks for it (R46)', () => {
    const file = readFile(commandsModel, 'message');

    expect(file).toContain(
      'Prints each event on a line of its own, as it arrives. This command always streams, so it has no flag for the body field stream.',
    );
    expect(file).not.toContain('"stream",');
  });

  it('marks a command whose body allows extra fields, and only that one', () => {
    const marker = '"allowsExtraFields": true},';
    const withBody = (changes: Partial<IMethodModel>, models = commandsModel.models): string =>
      readFile(
        {
          ...commandsModel,
          models,
          resources: commandsModel.resources.map((resource) => ({
            ...resource,
            methods: resource.methods
              .filter(({ name }) => name === 'update')
              .map((method) => ({ ...method, ...changes })),
          })),
        },
        'order',
      );
    const openModels = commandsModel.models.map((definition) =>
      definition.name === 'Address'
        ? { ...definition, additionalProperties: unknownType }
        : definition,
    );
    const address = { kind: TypeReferenceKind.model, name: 'Address', isNullable: false } as const;

    expect(readFile(commandsModel, 'order')).not.toContain('allowsExtraFields');
    expect(withBody({ bodyModelName: 'Address' })).not.toContain('allowsExtraFields');
    expect(withBody({ bodyModelName: 'Address' }, openModels)).toContain(marker);
    expect(
      withBody({ paramsComposedModels: [{ ...address, isEmptyObject: false }] }, openModels),
    ).toContain(marker);
  });

  it('marks the commands that change nothing, which need not wait for piped data', () => {
    const listMarks = (httpMethod: HttpMethod): string[] => {
      const model = {
        ...commandsModel,
        resources: commandsModel.resources.map((resource) => ({
          ...resource,
          methods: resource.methods.map((method) => ({ ...method, httpMethod })),
        })),
      };
      return readFile(model, 'order').match(/"onlyReads": true/gu) ?? [];
    };
    const commandCount = readFile(commandsModel, 'order').match(/^func handle/gmu)?.length;

    expect(listMarks(HttpMethod.get)).toHaveLength(commandCount ?? 0);
    expect(listMarks(HttpMethod.head)).toHaveLength(commandCount ?? 0);
    for (const httpMethod of [HttpMethod.post, HttpMethod.put, HttpMethod.delete]) {
      expect(listMarks(httpMethod), httpMethod).toEqual([]);
    }
  });

  it('says which list flags take null', () => {
    const file = readFile(commandsModel, 'v2only');

    expect(file).toMatch(/BodyPath: +"nicknames",\s+Nullable: +true,/u);
    expect(readFile(commandsModel, 'order')).not.toContain('Nullable');
  });

  it('marks a command whose body the spec closes, and no command whose spec does not say (R52)', () => {
    const marker = 'map[string]any{"refusesExtraFields": true},';

    expect(readFile(commandsModel, 'ordernote')).toContain(marker);
    expect(readFile(commandsModel, 'order')).not.toContain('refusesExtraFields');
  });

  it('marks a body that is a map, whose every key is an extra field', () => {
    const model = {
      ...commandsModel,
      resources: commandsModel.resources.map((resource) => ({
        ...resource,
        methods: resource.methods
          .filter(({ name }) => name === 'set_labels')
          .map((method) => ({
            ...method,
            parameters: method.parameters.map((parameter) =>
              parameter.name === method.bodyParameterName
                ? { ...parameter, type: mapType }
                : parameter,
            ),
          })),
      })),
    };

    expect(readFile(model, 'order')).toContain('map[string]any{"allowsExtraFields": true}');
  });
});
