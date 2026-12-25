import { fileURLToPath } from 'node:url';

import {
  CliOutputFormat,
  type ISdkModel,
  ModelNamingService,
  ResponseKind,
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

/** The model without the resources of this name, at the top level. */
const withoutResource = (model: ISdkModel, name: string): ISdkModel => ({
  ...model,
  resources: model.resources.filter((resource) => resource.name !== name),
});

beforeAll(async () => {
  petstoreModel = withPetstoreCliModule(
    await buildFixtureModel(toFixturePath('openapi/petstore-v3'), ['go', 'cli'], 'openapi.json'),
  );
  commandsModel = withoutResource(
    await buildFixtureModel(toFixturePath('cli-commands'), ['go', 'cli']),
    'messages',
  );
});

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

  it('says where the global flag goes that a parameter hides (R46)', () => {
    const file = readFile(commandsModel, 'order');

    expect(file).toContain(
      'After this command, --format sets a parameter of the request. To set the global flag of that name, put it before the resource: acme <flag> orders create',
    );
    expect(file.match(/Description:/gu)).toHaveLength(1);
  });

  it('reads an item’s JSON as its Go surface gives it', () => {
    const { goTarget } = commandsModel;
    if (goTarget === null) {
      throw new Error('the fixture has no Go target');
    }
    const v1Model = { ...commandsModel, goTarget: { ...goTarget, enableV2: false } };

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

    expect(file.match(/newDisplayOptions\(cmd, "jsonl", ""\)/gu)).toHaveLength(2);
    expect(file).toContain('newDisplayOptions(cmd, "yaml", "id")');
    expect(file).toContain('newDisplayOptions(cmd, "", "")');
  });
});
