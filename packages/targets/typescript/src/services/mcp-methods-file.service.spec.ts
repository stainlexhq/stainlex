import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModelNamingService } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { McpMethod } from '../../runtime/mcp-server/src/methods-resolver.js';
import { buildMcpFileRequest, defaultMcpServer } from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel, buildModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpMethodsFileService } from './mcp-methods-file.service.js';
import { ResourceLayoutService } from './resource-layout.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const typeScriptNamingService = new TypeScriptNamingService(new ModelNamingService());
const service = new McpMethodsFileService(
  new ResourceLayoutService(typeScriptNamingService),
  typeScriptNamingService,
);

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-mcp-methods-'));
afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

const operation = '{ responses: { "204": { description: Done } } }';
const itemParameters = '[{ name: holder_id, in: path, required: true, schema: { type: string } }]';
const spec = `
openapi: 3.1.0
info: { title: Acme, version: 1.0.0 }
paths:
  /status: { get: ${operation} }
  /holders: { get: ${operation}, post: ${operation} }
  /holders/{holder_id}:
    parameters: ${itemParameters}
    delete: ${operation}
  /holders/{holder_id}/cards:
    parameters: ${itemParameters}
    get: ${operation}
  /secrets: { get: ${operation}, post: ${operation} }
`;

/** Builds the file for a config whose `account_holders` resource takes the given extra keys. */
async function buildMethodsFile(holdersKeys = ''): Promise<string> {
  const model = await buildModel(
    scratchDirectory,
    spec,
    `
organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  $client: { methods: { get_status: get /status } }
  secrets: { methods: { list: get /secrets, rotate: { endpoint: post /secrets, mcp: false } } }
  account_holders:
    ${holdersKeys}
    methods:
      list: get /holders
      create: post /holders
      delete: delete /holders/{holder_id}
    subresources:
      cards:
        methods:
          list_all: get /holders/{holder_id}/cards
targets:
  typescript: { package_name: acme }
`,
  );
  const [file] = await service.buildFiles({
    ...buildMcpFileRequest(model),
    mcpServer: {
      ...defaultMcpServer,
      codePermissions: {
        isHttpGetAllowed: true,
        allowedMethodPatterns: ['^accountHolders\\.create$'],
        blockedMethodPatterns: [],
      },
    },
  });
  expect(file?.path).toBe('packages/mcp-server/src/methods.ts');
  return file?.content ?? '';
}

/** Reads the exported method table out of the file's text. */
function readMethods(content: string): McpMethod[] {
  const table = /export const mcpMethods: readonly McpMethod\[\] = (\[[^]*?\n\]);/u.exec(content);
  return JSON.parse(table?.[1] ?? '[]') as McpMethod[];
}

const namesOf = (methods: readonly McpMethod[]): string[] => methods.map(({ name }) => name);

describe('McpMethodsFileService (F31, M9 task 743)', () => {
  let methods: McpMethod[] = [];
  let content = '';

  beforeAll(async () => {
    content = await buildMethodsFile();
    methods = readMethods(content);
  });

  it('lists every method in declaration order, as the SDK calls it, saying which are hidden', () => {
    expect(
      methods.map(({ callName, name, httpMethod, httpPath, isExposed }) => {
        expect(callName).toBe(`client.${name}`);
        return [name, httpMethod, httpPath, isExposed];
      }),
    ).toEqual([
      ['getStatus', 'get', '/status', true],
      ['secrets.list', 'get', '/secrets', true],
      ['secrets.rotate', 'post', '/secrets', false],
      ['accountHolders.list', 'get', '/holders', true],
      ['accountHolders.create', 'post', '/holders', true],
      ['accountHolders.delete', 'delete', '/holders/{holder_id}', true],
      ['accountHolders.cards.listAll', 'get', '/holders/{holder_id}/cards', true],
    ]);
  });

  it('marks every method of a resource with mcp false as hidden, sub-resources included', async () => {
    const written = readMethods(await buildMethodsFile('mcp: false'));

    expect(written).toHaveLength(methods.length);
    expect(namesOf(written.filter(({ isExposed }) => isExposed))).toEqual([
      'getStatus',
      'secrets.list',
    ]);
  });

  it('marks a WebSocket method as hidden: submitted code has no way to open one', async () => {
    const model = await buildAcmeFixtureModel();
    const [accounts] = model.resources;
    const payload = accounts?.methods[0]?.responseType ?? null;
    if (accounts === undefined || payload === null) {
      throw new Error('the fixture has no resource with a response type');
    }
    const webSocketMethod = {
      name: 'connect_live',
      path: '/live',
      clientEvent: payload,
      serverEvent: payload,
      clientDiscriminator: 'type',
      serverDiscriminator: 'type',
      query: null,
      description: null,
      summary: null,
      excludedTargets: [],
      cli: { isEnabled: true },
      configKeyPath: 'resources.accounts.methods.connect_live',
      securityAlternatives: [],
    };
    const [file] = await service.buildFiles(
      buildMcpFileRequest({ ...model, resources: [{ ...accounts, webSocketMethod }] }),
    );

    expect(readMethods(file?.content ?? '').at(-1)).toEqual({
      callName: 'client.accounts.connectLive',
      name: 'accounts.connectLive',
      httpMethod: 'get',
      httpPath: '/live',
      isExposed: false,
    });
  });

  it('writes the configured permissions, an unset one left out', () => {
    const permissions = /export const configuredPermissions: MethodPermissions = (\{[^]*?\n\});/u;

    expect(JSON.parse(permissions.exec(content)?.[1] ?? 'null')).toEqual({
      allowHttpGets: true,
      allowedMethods: ['^accountHolders\\.create$'],
    });
  });
});
