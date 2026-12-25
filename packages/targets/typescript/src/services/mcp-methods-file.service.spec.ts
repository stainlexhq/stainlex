import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModelNamingService } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  allowedMethodsForCodeTool,
  blockedMethodsForCodeTool,
  type MethodPermissions,
  type SdkMethod,
} from '../../runtime/mcp-server/src/methods-resolver.js';
import { buildMcpFileRequest, defaultMcpServer } from '../test-support/mcp-server.spec-support.js';
import { buildModel } from '../test-support/sdk-pipeline.spec-support.js';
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
function readMethods(content: string): SdkMethod[] {
  const table = /export const sdkMethods: readonly SdkMethod\[\] = (\[[^]*?\n\]);/u.exec(content);
  return JSON.parse(table?.[1] ?? '[]') as SdkMethod[];
}

const namesOf = (methods: readonly SdkMethod[]): string[] => methods.map(({ name }) => name);

describe('McpMethodsFileService (F31, M9 task 743)', () => {
  let methods: SdkMethod[] = [];
  let content = '';

  beforeAll(async () => {
    content = await buildMethodsFile();
    methods = readMethods(content);
  });

  it('lists every exposed method in declaration order, as the SDK calls it', () => {
    expect(methods).toEqual([
      { callName: 'client.getStatus', name: 'getStatus', httpMethod: 'get', httpPath: '/status' },
      {
        callName: 'client.secrets.list',
        name: 'secrets.list',
        httpMethod: 'get',
        httpPath: '/secrets',
      },
      {
        callName: 'client.accountHolders.list',
        name: 'accountHolders.list',
        httpMethod: 'get',
        httpPath: '/holders',
      },
      {
        callName: 'client.accountHolders.create',
        name: 'accountHolders.create',
        httpMethod: 'post',
        httpPath: '/holders',
      },
      {
        callName: 'client.accountHolders.delete',
        name: 'accountHolders.delete',
        httpMethod: 'delete',
        httpPath: '/holders/{holder_id}',
      },
      {
        callName: 'client.accountHolders.cards.listAll',
        name: 'accountHolders.cards.listAll',
        httpMethod: 'get',
        httpPath: '/holders/{holder_id}/cards',
      },
    ]);
  });

  it('leaves out a method whose resource sets mcp false', async () => {
    const names = namesOf(readMethods(await buildMethodsFile('mcp: false')));

    expect(names).toEqual(['getStatus', 'secrets.list']);
  });

  it('writes the configured permissions, an unset one left out', () => {
    const permissions = /export const configuredPermissions: MethodPermissions = (\{[^]*?\n\});/u;

    expect(JSON.parse(permissions.exec(content)?.[1] ?? 'null')).toEqual({
      allowHttpGets: true,
      allowedMethods: ['^accountHolders\\.create$'],
    });
  });

  describe('the permission resolver', () => {
    const allow = (permissions: MethodPermissions): string[] =>
      namesOf(allowedMethodsForCodeTool(methods, permissions));

    it('allows every method when no allow setting is given', () => {
      expect(allow({})).toEqual(namesOf(methods));
      expect(allow({ allowHttpGets: false })).toEqual(namesOf(methods));
      expect(blockedMethodsForCodeTool(methods, {})).toEqual([]);
    });

    it('resolves GET-only plus allowed minus blocked', () => {
      const permissions = {
        allowHttpGets: true,
        allowedMethods: ['^accountHolders\\.create$'],
        blockedMethods: ['^secrets\\.'],
      };

      expect(allow(permissions)).toEqual([
        'getStatus',
        'accountHolders.list',
        'accountHolders.create',
        'accountHolders.cards.listAll',
      ]);
      expect(namesOf(blockedMethodsForCodeTool(methods, permissions))).toEqual([
        'secrets.list',
        'accountHolders.delete',
      ]);
    });

    it('blocks from everything when only blocked methods are given', () => {
      expect(allow({ blockedMethods: ['delete'] })).not.toContain('accountHolders.delete');
      expect(allow({ blockedMethods: ['delete'] })).toHaveLength(methods.length - 1);
    });

    it('matches patterns unanchored', () => {
      expect(allow({ allowedMethods: ['list'] })).toEqual([
        'secrets.list',
        'accountHolders.list',
        'accountHolders.cards.listAll',
      ]);
    });

    it('allows nothing for an empty allowed list', () => {
      expect(allow({ allowedMethods: [] })).toEqual([]);
    });
  });
});
