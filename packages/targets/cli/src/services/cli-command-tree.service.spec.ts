import { fileURLToPath } from 'node:url';

import {
  type IMethodModel,
  type ISdkModel,
  ModelNamingService,
  ResponseKind,
} from '@stainlex/sdk-model';
import { GoNamingService, GoSurface } from '@stainlex/target-go/naming';
import { UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { CliBodyKind } from '../enums/cli-body-kind.enum.js';
import { CliHandlerKind } from '../enums/cli-handler-kind.enum.js';
import type { ICliCommandLeaf } from '../interfaces/i-cli-command-leaf.js';
import type { ICliCommandTree } from '../interfaces/i-cli-command-tree.js';
import { CliCommandTreeService } from './cli-command-tree.service.js';

/** The CLI fixture: one method of each kind the CLI tells apart. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/cli/', import.meta.url),
);
const service = new CliCommandTreeService(new GoNamingService(new ModelNamingService()));
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go', 'cli']);
});

/** Builds the tree on one Go surface, v2 by default. */
function buildTree(source: ISdkModel = model, surface: GoSurface = GoSurface.v2): ICliCommandTree {
  return service.buildTree(source, { casing: source.casing, surface });
}

/** Finds a command by its group and name. */
function findLeaf(tree: ICliCommandTree, groupName: string, name: string): ICliCommandLeaf {
  const leaf = tree.groups
    .find((group) => group.name === groupName)
    ?.leaves.find((candidate) => candidate.name === name);
  if (leaf === undefined) {
    throw new Error(`the tree has no command ${groupName} ${name}`);
  }
  return leaf;
}

/** Changes each method of the top-level resources. */
function mapMethods(change: (method: IMethodModel) => IMethodModel): ISdkModel {
  return {
    ...model,
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map(change),
    })),
  };
}

describe('CliCommandTreeService (M10 task 794)', () => {
  it('joins sub-resources with a colon', () => {
    const [accounts, cardPrograms] = buildTree().groups;

    expect(accounts).toMatchObject({ name: 'accounts', fileStem: 'account' });
    expect(cardPrograms).toMatchObject({
      name: 'accounts:card-programs',
      fileStem: 'accountcardprogram',
      resourcePath: ['accounts', 'card_programs'],
    });
  });

  it('keeps declaration order', () => {
    const { groups } = buildTree();

    expect(groups.map(({ name }) => name)).toEqual([
      'accounts',
      'accounts:card-programs',
      'files',
      'messages',
    ]);
    expect(groups[0]?.leaves.map(({ name }) => name)).toEqual([
      'retrieve',
      'create',
      'list-members',
    ]);
  });

  it('drops a method with cli.enabled false and an empty group', () => {
    const { groups } = buildTree();

    expect(groups[0]?.leaves.map(({ method }) => method.name)).not.toContain('sync');
    expect(groups.map(({ name }) => name)).not.toContain('admin');
  });

  it('drops the methods the shape finder warns about, and the groups they leave empty', () => {
    const names = buildTree().groups.map(({ name }) => name);

    for (const name of ['sessions', 'notes', 'webhooks', 'realtime']) {
      expect(names).not.toContain(name);
    }
  });

  it('puts $client methods at the root', () => {
    expect(buildTree().clientCommands).toMatchObject([
      { name: 'health', goVariable: 'clientHealth', serviceChain: [] },
    ]);
  });

  it('reports a collision instead of overwriting', () => {
    const colliding = mapMethods((method) =>
      method.name === 'create' && method.specPointer === '/paths/~1accounts/post'
        ? {
            ...method,
            name: 'list-members',
            configKeyPath: 'resources.accounts.methods.list-members',
          }
        : method,
    );

    expect(() => buildTree(colliding)).toThrow(UnwritableSdkModelException);
    expect(() => buildTree(colliding)).toThrow(
      /resources\.accounts\.methods\.list-members.*resources\.accounts\.methods\.list_members/u,
    );
  });

  it('excludes methods excluded for go', () => {
    const accounts = buildTree().groups[0];

    expect(accounts?.leaves.map(({ method }) => method.name)).not.toContain('archive');
    const withoutHealth: ISdkModel = {
      ...model,
      client: {
        ...model.client,
        methods: model.client.methods.map((method) => ({ ...method, excludedTargets: ['go'] })),
      },
    };
    expect(buildTree(withoutHealth).clientCommands).toEqual([]);
  });

  it('names the services as the Go SDK names them', () => {
    expect(findLeaf(buildTree(), 'accounts:card-programs', 'list').serviceChain).toEqual([
      'Accounts',
      'CardPrograms',
    ]);
  });

  it.each([
    ['accounts', 'create', CliHandlerKind.plain, CliBodyKind.applicationJson],
    ['accounts', 'retrieve', CliHandlerKind.plain, CliBodyKind.emptyBody],
    ['accounts:card-programs', 'list', CliHandlerKind.paginated, CliBodyKind.emptyBody],
    ['files', 'upload', CliHandlerKind.plain, CliBodyKind.multipartFormEncoded],
    ['files', 'upload-raw', CliHandlerKind.plain, CliBodyKind.applicationOctetStream],
    ['files', 'download', CliHandlerKind.binaryResponse, CliBodyKind.emptyBody],
    ['messages', 'create', CliHandlerKind.streaming, CliBodyKind.applicationJson],
  ])('gives %s %s the handler %s and the body %s', (groupName, name, handlerKind, bodyKind) => {
    expect(findLeaf(buildTree(), groupName, name)).toMatchObject({ handlerKind, bodyKind });
  });

  it('streams an event-stream response with no streaming block on v2 only, as the Go SDK does', () => {
    const { streaming } = findLeaf(buildTree(), 'messages', 'create').method;
    const unconfigured = mapMethods((method) =>
      method.name === 'download' ? { ...method, unconfiguredEventStream: streaming } : method,
    );

    expect(findLeaf(buildTree(unconfigured), 'files', 'download').handlerKind).toBe(
      CliHandlerKind.streaming,
    );
    expect(findLeaf(buildTree(unconfigured, GoSurface.v1), 'files', 'download').handlerKind).toBe(
      CliHandlerKind.binaryResponse,
    );
  });

  it('gives each command a Go variable of its own', () => {
    const [accounts, ...others] = model.resources;
    const [create] = accounts?.methods.filter(({ name }) => name === 'create') ?? [];
    if (accounts === undefined || create === undefined) {
      throw new Error('the CLI fixture has no accounts.create');
    }
    // `accounts card-programs-list` and `accounts:card-programs list` are both accountsCardProgramsList.
    const clashing: ISdkModel = {
      ...model,
      resources: [
        { ...accounts, methods: [...accounts.methods, { ...create, name: 'card_programs_list' }] },
        ...others,
      ],
    };
    const tree = buildTree(clashing);

    expect(findLeaf(tree, 'accounts', 'card-programs-list').goVariable).toBe(
      'accountsCardProgramsList2',
    );
    expect(findLeaf(tree, 'accounts:card-programs', 'list').goVariable).toBe(
      'accountsCardProgramsList',
    );
  });

  it('gives each resource a file of its own when their Go names differ only in case', () => {
    const [files] = model.resources.filter(({ name }) => name === 'files');
    if (files === undefined) {
      throw new Error('the CLI fixture has no files resource');
    }
    const clashing: ISdkModel = {
      ...model,
      resources: ['foo_bar', 'foobar', 'foob_ar'].map((name) => ({ ...files, name })),
    };
    const listStems = (): string[] => buildTree(clashing).groups.map(({ fileStem }) => fileStem);

    expect(buildTree(clashing).groups.map(({ name }) => name)).toEqual([
      'foo-bar',
      'foobar',
      'foob-ar',
    ]);
    expect(listStems()).toEqual(['foobar_', 'foobar', 'foobar_2']);
    expect(listStems()).toEqual(listStems());
  });

  it('keeps a resource file and a variable off the names of the fixed runtime', () => {
    const [files] = model.resources.filter(({ name }) => name === 'files');
    const [upload] = files?.methods ?? [];
    if (files === undefined || upload === undefined) {
      throw new Error('the CLI fixture has no files.upload');
    }
    const reserved: ISdkModel = {
      ...model,
      resources: [
        { ...files, name: 'versions' },
        { ...files, name: 'flag', methods: [{ ...upload, name: 'options' }] },
      ],
    };
    const [versions, flag] = buildTree(reserved).groups;

    expect(versions).toMatchObject({ name: 'versions', fileStem: 'version_' });
    expect(flag?.leaves[0]?.goVariable).toBe('flagOptions2');
  });

  it('keeps a variable off the name of another command’s handler', () => {
    const [files] = model.resources.filter(({ name }) => name === 'files');
    const [upload] = files?.methods ?? [];
    if (files === undefined || upload === undefined) {
      throw new Error('the CLI fixture has no files.upload');
    }
    // `files upload` is run by handleFilesUpload, as `handle files-upload` would be named.
    const clashing: ISdkModel = {
      ...model,
      resources: [
        { ...files, methods: [upload] },
        { ...files, name: 'handle', methods: [{ ...upload, name: 'files_upload' }] },
      ],
    };

    expect(buildTree(clashing).groups[1]?.leaves[0]?.goVariable).toBe('handleFilesUpload2');
  });

  it('writes a text response out as it writes a file, since the Go SDK hands both over unread', () => {
    const textual = mapMethods((method) =>
      method.name === 'download' ? { ...method, responseKind: ResponseKind.text } : method,
    );

    expect(findLeaf(buildTree(textual), 'files', 'download').handlerKind).toBe(
      CliHandlerKind.binaryResponse,
    );
  });

  it('names files and variables the same whatever order the config lists the resources in', () => {
    const [files] = model.resources.filter(({ name }) => name === 'files');
    const [accounts] = model.resources.filter(({ name }) => name === 'accounts');
    if (files === undefined || accounts === undefined) {
      throw new Error('the CLI fixture has no files or accounts');
    }
    const [upload] = files.methods;
    const [cards] = accounts.subresources;
    if (upload === undefined || cards === undefined) {
      throw new Error('the CLI fixture has no files.upload or card programs');
    }
    // Three resources of one file, and two commands of one variable.
    const resources = [
      { ...files, name: 'foo_bar', methods: [upload] },
      { ...files, name: 'foob_ar', methods: [upload] },
      { ...files, name: 'foobar', methods: [upload] },
      { ...accounts, methods: [{ ...upload, name: 'card_programs_list' }] },
    ];
    const readNames = (source: ISdkModel): string[] =>
      buildTree(source)
        .groups.flatMap(({ fileStem, leaves, name }) => [
          `${name}: ${fileStem}`,
          ...leaves.map((leaf) => `${name} ${leaf.name}: ${leaf.goVariable}`),
        ])
        .sort();
    const names = readNames({ ...model, resources });

    expect(readNames({ ...model, resources: [...resources].reverse() })).toEqual(names);
    expect(names).toEqual(
      expect.arrayContaining(['foobar: foobar', 'foo-bar: foobar_', 'foob-ar: foobar_2']),
    );
    expect(names).toContain('accounts:card-programs list: accountsCardProgramsList');
    expect(names).toContain('accounts card-programs-list: accountsCardProgramsList2');
  });
});
