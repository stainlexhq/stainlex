import { readdirSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CredentialRole,
  type IMcpServerModel,
  type ISdkModel,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import type { ITargetWriterContext } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { mcpServerDependencies } from '../constants/mcp-server-dependencies.constant.js';
import {
  defaultMcpServer,
  emptySdkJson,
  withCredentialOptions,
  withRequiredSettings,
} from '../test-support/mcp-server.spec-support.js';
import {
  buildAcmeFixtureModel,
  typeScriptWriter,
} from '../test-support/sdk-pipeline.spec-support.js';

const workerPrefix = 'packages/mcp-server/cloudflare-worker/';
const context: ITargetWriterContext = {
  generatorVersion: '0.0.0-test',
  sdkJson: emptySdkJson,
  dependencyReleases: new Map(),
};
const oauthAuthorizationFlow = {
  authorizationUrl: 'https://auth.acme.example/authorize',
  tokenUrl: 'https://auth.acme.example/token',
  scopes: ['read', 'write'],
};

let model: ISdkModel;

/** Gives the model an MCP server with a Worker. */
function withServer(source: ISdkModel, parts: Partial<IMcpServerModel> = {}): ISdkModel {
  const mcpServer = { ...defaultMcpServer, isCloudflareWorkerGenerated: true, ...parts };
  return { ...source, typescriptTarget: { target: 'typescript', packageName: 'acme', mcpServer } };
}

/** Writes the SDK, and reads the Worker's files by their paths in its folder. */
async function writeWorker(source: ISdkModel): Promise<ReadonlyMap<string, string>> {
  const files = await typeScriptWriter.write(source, context);
  return new Map(
    files
      .filter(({ path }) => path.startsWith(workerPrefix))
      .map(({ path, content }) => [path.slice(workerPrefix.length), content]),
  );
}

/** The findings on the authorization flow. */
function listFlowFindings(source: ISdkModel): ReadonlyArray<string | undefined> {
  return typeScriptWriter
    .inspect(source)
    .warnings.filter(({ code }) => code === 'MCP/OAuthFlowUnusable')
    .map(({ severity }) => severity);
}

beforeAll(async () => {
  model = await buildAcmeFixtureModel();
});

describe('McpWorkerFilesService (F31, D196, D197, M9 task 759)', () => {
  it('writes no Worker without generate_cloudflare_worker', async () => {
    const worker = await writeWorker(withServer(model, { isCloudflareWorkerGenerated: false }));

    expect([...worker.keys()]).toEqual([]);
  });

  it('writes a .gitignore, and has no template that npm would leave out of a published stainlex', async () => {
    const worker = await writeWorker(withServer(model));
    const templates = readdirSync(fileURLToPath(new URL('../../runtime', import.meta.url)), {
      recursive: true,
      encoding: 'utf8',
    });

    expect(worker.get('.gitignore')?.split('\n')).toEqual(
      expect.arrayContaining(['.dev.vars*', '.wrangler', 'node_modules']),
    );
    expect(
      templates.filter((path) => ['.gitignore', '.npmignore', '.npmrc'].includes(basename(path))),
    ).toEqual([]);
  });

  it('writes a Worker that names no account, and says where the id of the storage goes', async () => {
    const worker = await writeWorker(withServer(model, { packageName: '@Acme/sdk_mcp' }));
    const wrangler = JSON.parse(worker.get('wrangler.jsonc') ?? '') as object;

    expect(wrangler).toMatchObject({
      name: 'acme-sdk-mcp',
      main: 'src/index.ts',
      kv_namespaces: [{ binding: 'OAUTH_KV', id: '<your-kv-namespace-id>' }],
    });
    expect(wrangler).not.toHaveProperty('account_id');
    expect(worker.get('README.md')).toContain('wrangler kv namespace create OAUTH_KV');
    expect(worker.get('README.md')).toContain('`<your-kv-namespace-id>`');
  });

  it('builds one consent field per credential option', async () => {
    const source = withCredentialOptions(model, [
      ['api_key', 'ACME_API_KEY', 'The "key" of your account'],
      ['user', 'ACME_USER', null],
      ['host_name', 'ACME_HOST', null],
    ]);
    const [apiKey, user, hostName, ...others] = source.client.options;
    if (apiKey === undefined || user === undefined || hostName === undefined) {
      throw new Error('the model has three options');
    }
    const options = [
      apiKey,
      { ...user, credentialRole: CredentialRole.username, isRequired: false },
      // Part of the base URL: a user of the Worker must not decide where requests go (R74).
      { ...hostName, serverVariable: 'host' },
      { ...apiKey, name: 'org_id', credentialRole: null },
      ...others,
    ].map((option) => ({ ...option, securitySchemeName: 'BearerAuth' }));
    const worker = await writeWorker(
      withServer({ ...source, client: { ...source.client, options } }),
    );
    const entry = worker.get('src/index.ts') ?? '';

    expect(entry.match(/\bkey: /gu)).toHaveLength(2);
    expect(entry).toMatch(
      /key: 'apiKey',\s+label: 'Api key',\s+description: 'The "key" of your account',\s+type: 'password',\s+isRequired: true,/u,
    );
    expect(entry).toMatch(
      /key: 'user',\s+label: 'User',\s+description: null,\s+type: 'string',\s+isRequired: false/u,
    );
    expect(entry).toContain('authorizationFlow: null');
  });

  it('has no code tool', async () => {
    const worker = await writeWorker(withServer(model));
    const imported = [...worker.values()].flatMap((content) =>
      [...content.matchAll(/from '\.\.\/\.\.\/src\/([\w-]+)'/gu)].map(([, name]) => name),
    );

    expect(imported).toContain('tool-server');
    expect(worker.get('src/index.ts')).toContain(
      'endpointTools: endpointTools as EndpointToolFile',
    );
    expect(imported.filter((name) => /code|options|^server$|^http$/u.test(name ?? ''))).toEqual([]);
  });

  it('declares every package its sources import, at one exact version, but for those of the server', async () => {
    const worker = await writeWorker(withServer(model));
    const manifest = JSON.parse(worker.get('package.json') ?? '') as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const sources = [...worker].filter(([path]) => path.endsWith('.ts'));
    const imported = new Set(
      sources.flatMap(([, content]) =>
        [...content.matchAll(/from '(@?[a-z][^'/]*(?:\/[^'/]+)?)/gu)].map(([, name = '']) =>
          name.startsWith('@') ? name : (name.split('/')[0] ?? ''),
        ),
      ),
    );

    expect(manifest.dependencies).toEqual(mcpServerDependencies.worker);
    expect(manifest.devDependencies).toEqual(mcpServerDependencies.workerDevelopment);
    const versions = Object.values({ ...manifest.dependencies, ...manifest.devDependencies });
    expect(versions.filter((version) => !/^\d+\.\d+\.\d+$/u.test(version))).toEqual([]);
    const own = Object.keys(manifest.dependencies);
    const servers = Object.keys(mcpServerDependencies.server);
    // The runtime has its own modules, such as `cloudflare:workers`.
    const packages = [...imported].filter((name) => !name.startsWith('cloudflare:'));
    expect(packages.filter((name) => ![...own, ...servers].includes(name))).toEqual([]);
    expect(own.filter((name) => !imported.has(name))).toEqual([]);
  });

  it('asks for no credentials with an authorization flow, and says how to register the app', async () => {
    const worker = await writeWorker(withServer(model, { oauthAuthorizationFlow }));

    expect(worker.get('src/index.ts')).toMatch(
      /clientProperties: \[\],\s+authorizationFlow: \{\s+authorizationUrl: 'https:\/\/auth\.acme\.example\/authorize',[^}]*scopes: \['read', 'write'\],\s+option: 'apiKey',/u,
    );
    expect(worker.get('README.md')).toContain('wrangler secret put OAUTH_CLIENT_SECRET');
    expect(worker.get('README.md')).toContain('look at `OAUTH_CLIENT_SECRET` first');
    expect((await writeWorker(withServer(model))).get('README.md')).not.toContain('OAUTH_CLIENT');
  });

  it('says what a rebuild overwrites, and what to do about a Worker that Stainless generated', async () => {
    const readme = (await writeWorker(withServer(model))).get('README.md') ?? '';

    expect(readme).toContain('`--integrate`');
    expect(readme).toContain('"deleted_classes": ["MyMCP"]');
    expect(readme).toContain('deletes its data for good');
  });

  it('names what the operator has to set besides', async () => {
    const worker = await writeWorker(withServer(withRequiredSettings(model)));

    expect(worker.get('README.md')).toContain(
      '`ACME_ORG_ID`, `ACME_BASE_URL`. Add each under `vars`',
    );
  });

  it('points to the Worker in the README of the server', async () => {
    const readMe = async (source: ISdkModel): Promise<string> =>
      (await typeScriptWriter.write(source, context)).find(
        ({ path }) => path === 'packages/mcp-server/README.md',
      )?.content ?? '';

    expect(await readMe(withServer(model))).toContain('## Cloudflare Worker');
    expect(await readMe(withServer(model, { isCloudflareWorkerGenerated: false }))).not.toContain(
      '## Cloudflare Worker',
    );
  });
});

describe('McpWorkerSettingsService (F31, D196, M9 task 759)', () => {
  it('reports an authorization flow with which nobody could sign in', () => {
    const list = (parts: Partial<IMcpServerModel>, source = model): readonly unknown[] =>
      listFlowFindings(withServer(source, parts));
    const { client } = model;
    const securitySchemes = client.securitySchemes.map((scheme) => ({
      ...scheme,
      kind: SecuritySchemeKind.apiKey,
    }));

    expect(list({})).toEqual([]);
    expect(list({ oauthAuthorizationFlow })).toEqual([]);
    expect(list({ oauthAuthorizationFlow: { ...oauthAuthorizationFlow, tokenUrl: null } })).toEqual(
      ['error'],
    );
    expect(
      list({
        oauthAuthorizationFlow: { ...oauthAuthorizationFlow, tokenUrl: 'http://auth.acme.example' },
      }),
    ).toEqual(['error']);
    expect(
      list({ oauthAuthorizationFlow }, { ...model, client: { ...client, securitySchemes } }),
    ).toEqual(['error']);
    expect(list({ oauthAuthorizationFlow, isCloudflareWorkerGenerated: false })).toEqual([
      'warning',
    ]);
  });

  it('reports a flow that leaves another required credential without a value', async () => {
    const [bearer] = model.client.options;
    if (bearer === undefined) {
      throw new Error('the model has an option');
    }
    const withSecond = (parts: Partial<typeof bearer>): ISdkModel => {
      const second = {
        ...bearer,
        name: 'partner_key',
        environmentVariable: 'ACME_PARTNER_KEY',
        securitySchemeName: 'PartnerKey',
        ...parts,
      };
      const client = { ...model.client, options: [bearer, second] };
      return withServer({ ...model, client }, { oauthAuthorizationFlow });
    };
    const required = withSecond({});
    const [warning] = typeScriptWriter
      .inspect(required)
      .warnings.filter(({ code }) => code === 'MCP/OAuthFlowUnusable');

    expect(warning?.severity).toBe('error');
    expect(warning?.description).toContain('partner_key');
    // The Worker asks for both instead.
    const entry = (await writeWorker(required)).get('src/index.ts') ?? '';
    expect(entry).toContain('authorizationFlow: null');
    expect(entry).toContain("key: 'partnerKey'");
    expect(listFlowFindings(withSecond({ isRequired: false }))).toEqual([]);
    expect(listFlowFindings(withSecond({ defaultValue: 'none' }))).toEqual([]);
  });
});
