import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { GoNamingService, GoSurface } from '@stainlex/target-go/naming';
import type { ICliCommandMap } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { buildCommandsModel } from '../../test/commands-cli.js';
import { buildCliWriteContext } from '../test-support/cli-write-context.spec-support.js';
import { CliCommandMapService } from './cli-command-map.service.js';
import { CliCommandRenderer } from './cli-command-renderer.service.js';
import { CliFlagMapper } from './cli-flag-mapper.service.js';
import { CliFlagTypeService } from './cli-flag-type.service.js';
import { CliHandlerRenderer } from './cli-handler-renderer.service.js';
import { CliResourceFileService } from './cli-resource-file.service.js';

const fixturesDirectory = fileURLToPath(
  new URL('../../../../conformance/fixtures/', import.meta.url),
);

/** Builds the command map of a model's CLI. */
function buildCommandMap(model: ISdkModel): ICliCommandMap {
  const modelNamingService = new ModelNamingService();
  const cliFlagTypeService = new CliFlagTypeService();
  return new CliCommandMapService(
    new CliResourceFileService(
      new CliFlagMapper(modelNamingService, cliFlagTypeService),
      new CliCommandRenderer(cliFlagTypeService),
      new CliHandlerRenderer(new GoNamingService(modelNamingService)),
    ),
  ).buildCommandMap(buildCliWriteContext(model));
}

describe('CliCommandMapService (M10 task 817)', () => {
  let commandsModel: ISdkModel;

  /** The command map of a conformance fixture, with the two targets of the `cli-commands` fixture. */
  async function buildFixtureCommandMap(fixture: string): Promise<ICliCommandMap> {
    const model = await buildFixtureModel(`${fixturesDirectory}${fixture}`, ['go', 'cli']);
    const { cliTarget, goTarget } = commandsModel;
    return buildCommandMap({ ...model, cliTarget, goTarget });
  }

  beforeAll(async () => {
    commandsModel = await buildCommandsModel(GoSurface.v2);
  });

  it('maps cards.list to cards list', async () => {
    const { commands } = await buildFixtureCommandMap('client-core-static');

    expect(commands.find(({ target }) => target === 'cards.list')).toEqual({
      target: 'cards.list',
      commandPath: ['cards', 'list'],
      flags: [],
      bodyInput: 'flags',
      streamArgument: null,
    });
  });

  it('names the global flag of each client option and of the environment', async () => {
    const { clientFlags } = await buildFixtureCommandMap('client-core-static');

    expect(clientFlags).toEqual([
      { option: 'api_key', flag: '--api-key' },
      { option: 'environment', flag: '--environment' },
    ]);
  });

  it('pipes a body, passes a path or query argument as a flag, and marks a whole body and a file', async () => {
    const { clientFlags, commands } = await buildFixtureCommandMap('parameters');
    const toEntry = (target: string): object | undefined =>
      commands.find((command) => command.target === target);

    expect(clientFlags).toEqual([]);
    expect(toEntry('pets.search')).toMatchObject({
      bodyInput: 'stdin',
      flags: expect.arrayContaining([
        { argument: 'name', flag: '--name', isInBody: true, isWholeBody: false, isFile: false },
        { argument: 'page', flag: '--page', isInBody: false, isWholeBody: false, isFile: false },
      ]) as object[],
    });
    expect(toEntry('pets.create_batch')).toMatchObject({
      bodyInput: 'stdin',
      flags: [
        { argument: 'items', flag: '--items', isInBody: true, isWholeBody: true, isFile: false },
      ],
    });
    expect(toEntry('pets.upload_image')).toMatchObject({
      bodyInput: 'flags',
      flags: expect.arrayContaining([
        { argument: 'body', flag: '--body', isInBody: true, isWholeBody: true, isFile: true },
      ]) as object[],
    });
  });

  it('names the body field that switches a stream on, which has no flag', () => {
    const { commands } = buildCommandMap(commandsModel);

    expect(
      commands
        .filter(({ streamArgument }) => streamArgument !== null)
        .map(({ flags, streamArgument }) => [
          streamArgument,
          flags.some(({ argument }) => argument === streamArgument),
        ]),
    ).toContainEqual(['stream', false]);
  });
});
