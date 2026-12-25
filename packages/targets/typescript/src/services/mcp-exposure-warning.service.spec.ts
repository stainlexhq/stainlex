import {
  type IMethodModel,
  type IResourceModel,
  type ISdkModel,
  ModelNamingService,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { createCallPolicy, type McpMethod } from '../../runtime/mcp-server/src/methods-resolver.js';
import { defaultMcpServer } from '../test-support/mcp-server.spec-support.js';
import {
  buildAcmeFixtureModel,
  createTypeScriptWriter,
} from '../test-support/sdk-pipeline.spec-support.js';

/** The Warning about a hidden method whose request an exposed one also sends (F31, R49), as the writer raises it. */

const code = 'MCP/HiddenMethodReachable';
const writer = createTypeScriptWriter(new ModelNamingService());

let model: ISdkModel;
let retrieve: IMethodModel;
let create: IMethodModel;

/** Copies a method under another name, hidden from MCP or not. */
const copyAs = (method: IMethodModel, name: string, isExposed: boolean): IMethodModel => ({
  ...method,
  name,
  configKeyPath: `resources.accounts.methods.${name}`,
  mcp: { ...method.mcp, isExposed },
});

/** Lists the writer's findings of the code for an SDK whose `accounts` resource has the given parts. */
function listFindings(
  accounts: Partial<IResourceModel>,
  mcpServer: typeof defaultMcpServer | null = defaultMcpServer,
): ReadonlyArray<readonly [string | null | undefined, string]> {
  const resources = model.resources.map((resource) => ({ ...resource, ...accounts }));
  const typescriptTarget = { target: 'typescript', packageName: 'acme', mcpServer };
  return writer
    .inspect({ ...model, resources, typescriptTarget })
    .warnings.filter((warning) => warning.code === code)
    .map(({ configKeyPath, description }) => [configKeyPath, description] as const);
}

beforeAll(async () => {
  model = await buildAcmeFixtureModel();
  const [first, second] = model.resources[0]?.methods ?? [];
  if (first === undefined || second === undefined) {
    throw new Error('the fixture has no two methods');
  }
  [retrieve, create] = [first, second];
});

describe('MCP/HiddenMethodReachable', () => {
  it('names a hidden method and the exposed one that sends the same request', () => {
    const hidden = copyAs(retrieve, 'fetch', false);

    expect(listFindings({ methods: [retrieve, create, hidden] })).toEqual([
      [
        'resources.accounts.methods.fetch',
        expect.stringMatching(
          /^`accounts\.fetch` is hidden .*`accounts\.retrieve` sends the same request \(GET \/accounts\/\{account_id\}\)/u,
        ),
      ],
    ]);
  });

  it('sees one request in two paths that differ only by their parameter names', () => {
    const hidden = { ...copyAs(retrieve, 'fetch', false), path: '/accounts/{id}' };

    expect(listFindings({ methods: [retrieve, hidden] })).toHaveLength(1);
  });

  it('names every exposed method that sends the request, in one finding', () => {
    const [finding, ...others] = listFindings({
      methods: [retrieve, copyAs(retrieve, 'get', true), copyAs(retrieve, 'fetch', false)],
    });

    expect(others).toEqual([]);
    expect(finding?.[1]).toMatch(/`accounts\.retrieve`, `accounts\.get` send the same request/u);
  });

  it('finds the pair across resources', () => {
    const [accounts] = model.resources;
    if (accounts === undefined) {
      throw new Error('the fixture has no resource');
    }
    const subresource: IResourceModel = {
      ...accounts,
      name: 'archive',
      methods: [copyAs(retrieve, 'fetch', false)],
      subresources: [],
    };

    expect(listFindings({ methods: [retrieve], subresources: [subresource] })).toEqual([
      [expect.any(String), expect.stringContaining('`accounts.archive.fetch` is hidden')],
    ]);
  });

  it('says nothing when the request is hidden everywhere, or differs by its verb', () => {
    expect(
      listFindings({ methods: [copyAs(retrieve, 'fetch', false), copyAs(retrieve, 'get', false)] }),
    ).toEqual([]);
    expect(
      listFindings({
        methods: [create, { ...copyAs(retrieve, 'list', false), path: create.path }],
      }),
    ).toEqual([]);
  });

  it.each([
    ['/users/{id}', '/users/{user_id}'],
    ['/users/export', '/users/{id}'],
    ['/users/{id}', '/users/export'],
    ['/users/{id}', '/users/{id}?beta=true'],
    ['/files/{name}.json', '/files/list.{kind}'],
    ['/files/{name}.json', '/files/{id}.json'],
    ['/users', '/accounts'],
    ['/users#admin', '/users'],
    ['/users', '/users?beta=true#admin'],
    ['/reports/top%20secret', '/reports/top secret'],
    ['/reports/top%20secret', '/reports/{name}'],
    ['/reports/a%2Fb', '/reports/a/b'],
    ['/reports/%7Bid%7D', '/reports/{id}'],
    ['/users/export/', '/users/export'],
    ['/users/{id}/delete', '/users/me/{action}'],
    ['/reports/%zz', '/reports/%zz'],
    ['/reports/a%5Cb', '/reports/a%5Cb'],
  ])('agrees with the server on whether %s, hidden, is reachable through %s', (hidden, exposed) => {
    const toRoute = (name: string, httpPath: string, isExposed: boolean): McpMethod => ({
      callName: `client.${name}`,
      name,
      httpMethod: retrieve.httpMethod,
      httpPath,
      isExposed,
    });
    const policy = createCallPolicy(
      [toRoute('hidden', hidden, false), toRoute('exposed', exposed, true)],
      {},
    );
    // `list` fills both file templates, the one pair neither of which is narrower.
    const request = hidden.replaceAll(/\{[^}]*\}|#.*$/gu, (part) =>
      part.startsWith('#') ? '' : 'list',
    );
    const findings = listFindings({
      methods: [
        { ...copyAs(retrieve, 'hidden', false), path: hidden },
        { ...copyAs(retrieve, 'exposed', true), path: exposed },
      ],
    });

    expect(findings.length > 0).toBe(policy.mayRun(retrieve.httpMethod, request));
  });

  it('says nothing when the config blocks one of the methods, which stops the request', () => {
    const methods = [retrieve, copyAs(retrieve, 'fetch', false)];
    const listBlocked = (pattern: string): number =>
      listFindings(
        { methods },
        {
          ...defaultMcpServer,
          codePermissions: {
            ...defaultMcpServer.codePermissions,
            blockedMethodPatterns: [pattern],
          },
        },
      ).length;

    expect(['retrieve', 'fetch', 'create', '('].map(listBlocked)).toEqual([0, 0, 1, 1]);
  });

  it('says nothing without an MCP server, or without its code tool', () => {
    const methods = [retrieve, copyAs(retrieve, 'fetch', false)];

    expect(listFindings({ methods }, null)).toEqual([]);
    expect(listFindings({ methods }, { ...defaultMcpServer, isCodeToolEnabled: false })).toEqual(
      [],
    );
  });
});
