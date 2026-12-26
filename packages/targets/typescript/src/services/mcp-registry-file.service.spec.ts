import { readFileSync } from 'node:fs';

import type { ISdkModel } from '@stainlex/sdk-model';
import { Ajv } from 'ajv';
import { beforeAll, describe, expect, it } from 'vitest';

import type { IMcpRegistryServer } from '../interfaces/i-mcp-registry-server.js';
import {
  buildMcpFileRequest,
  defaultMcpServer,
  withCredentialOptions,
  withRequiredSettings,
} from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpNamingService } from './mcp-naming.service.js';
import { McpPackageFilesService } from './mcp-package-files.service.js';
import { McpRegistryFileService } from './mcp-registry-file.service.js';

const service = new McpRegistryFileService(new McpNamingService());
const packageFilesService = new McpPackageFilesService([], new McpNamingService());

/** The Registry's own schema, `server.schema.json` of 2025-12-11, as published. */
const registrySchema = JSON.parse(
  readFileSync(
    new URL('../../../../../test/fixtures/mcp-registry/server.schema.json', import.meta.url),
    'utf8',
  ),
) as object;

let plainModel: ISdkModel;

/** Gives the model a production repository. */
const withRepository = (repositorySlug: string | null): ISdkModel => ({
  ...plainModel,
  typescriptTarget: {
    target: 'typescript',
    packageName: 'acme',
    mcpServer: defaultMcpServer,
    repositorySlug,
  },
});

/** Reads the `package.json` of the server. */
async function readManifest(model: ISdkModel): Promise<object> {
  const [manifest] = await packageFilesService.buildFiles(buildMcpFileRequest(model));
  return JSON.parse(manifest?.content ?? '') as object;
}

beforeAll(async () => {
  plainModel = withRequiredSettings(
    withCredentialOptions(await buildAcmeFixtureModel(), [
      ['api_key', 'ACME_API_KEY', 'The\nkey.'],
    ]),
  );
});

describe('McpRegistryFileService (F31, D199, M9 task 774)', () => {
  it('writes server.json for a GitHub repository', async () => {
    const model = withRepository('Acme-Org/acme.node');
    const [file] = await service.buildFiles(buildMcpFileRequest(model));
    const server = JSON.parse(file?.content ?? '') as IMcpRegistryServer;

    expect(file?.path).toBe('packages/mcp-server/server.json');
    expect(server).toMatchObject({
      name: 'io.github.Acme-Org/acme.node',
      version: '0.1.0-alpha.1',
      packages: [
        {
          registryType: 'npm',
          identifier: 'acme-mcp',
          version: '0.1.0-alpha.1',
          transport: { type: 'stdio' },
          environmentVariables: [
            { name: 'ACME_API_KEY', description: 'The key.', isRequired: true, isSecret: true },
            { name: 'ACME_ORG_ID', isRequired: true, isSecret: false },
            { name: 'ACME_BASE_URL', isRequired: true, isSecret: false },
          ],
        },
      ],
    });
    expect(await readManifest(model)).toMatchObject({ mcpName: server.name });
  });

  it("fits the Registry's schema, also with a long API name", async () => {
    const model = withRepository('acme/sdk');
    const client = { ...model.client, className: `Acme${'x'.repeat(200)}` };
    const [file] = await service.buildFiles(buildMcpFileRequest({ ...model, client }));
    const ajv = new Ajv({ strict: false, validateFormats: false });

    ajv.validate(registrySchema, JSON.parse(file?.content ?? ''));
    expect(ajv.errors).toBeNull();
  });

  it('writes no server.json without one', async () => {
    const model = withRepository(null);

    expect(await service.buildFiles(buildMcpFileRequest(model))).toEqual([]);
    expect(await readManifest(model)).not.toHaveProperty('mcpName');
  });
});
