import type { IMcpServerModel, ISdkModel } from '@stainlex/sdk-model';
import { DocsSearchService, type ISdkJson } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import type { IMcpServerFileRequest } from '../interfaces/i-mcp-server-file-request.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpDocsSearchFileService } from './mcp-docs-search-file.service.js';

const mcpServer: IMcpServerModel = {
  packageName: 'acme-mcp',
  isCodeToolEnabled: true,
  isDocsToolEnabled: true,
  isCloudflareWorkerGenerated: false,
  instructions: null,
  oauthResourceMetadata: null,
  oauthAuthorizationFlow: null,
  codePermissions: {
    isHttpGetAllowed: null,
    allowedMethodPatterns: null,
    blockedMethodPatterns: [],
  },
  docker: null,
};

/** An SDKJSON with a README per language and no resource. */
const sdkJson: ISdkJson = {
  name: 'acme',
  kind: 'spec',
  security_schemes: [],
  resources: {},
  diagnostics: {},
  metadata: {},
  readme: { typescript: '# Acme TypeScript', python: '# Acme Python\n' },
  decls: {},
  snippets: {},
  snippetResponses: {},
  docs: { languages: ['typescript', 'python'] },
};

const fileService = new McpDocsSearchFileService(new DocsSearchService());
let model: ISdkModel;

beforeAll(async () => {
  model = await buildAcmeFixtureModel();
});

describe('McpDocsSearchFileService', () => {
  it('writes the index, then the README of each language as it is', async () => {
    const request: IMcpServerFileRequest = { mcpServer, model, sdkJson };

    expect(await fileService.buildFiles(request)).toEqual([
      { path: 'packages/mcp-server/src/docs-index.json', content: '[]\n' },
      { path: 'packages/mcp-server/src/readmes/typescript.md', content: '# Acme TypeScript' },
      { path: 'packages/mcp-server/src/readmes/python.md', content: '# Acme Python\n' },
    ]);
  });
});
