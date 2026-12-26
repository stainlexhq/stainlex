import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import type { IMcpbManifest } from '../interfaces/i-mcpb-manifest.js';
import {
  buildMcpFileRequest,
  withCredentialOptions,
  withRequiredSettings,
} from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpBundleManifestService } from './mcp-bundle-manifest.service.js';
import { McpNamingService } from './mcp-naming.service.js';

const manifestService = new McpBundleManifestService(new McpNamingService());
const hostileName = `tok"en</script>\n\${x}`;
const hostileDescription = `Key "with" \`quotes\` \\ and \${user_config.OTHER}\nnewline`;

let model: ISdkModel;

/** Builds the manifest for a model and parses what was written, as a host does. */
async function buildManifest(source: ISdkModel): Promise<IMcpbManifest> {
  const files = await manifestService.buildFiles(buildMcpFileRequest(source));
  expect(files.map(({ path }) => path)).toEqual(['packages/mcp-server/manifest.json']);
  return JSON.parse(files[0]?.content ?? '') as IMcpbManifest;
}

beforeAll(async () => {
  model = withCredentialOptions(await buildAcmeFixtureModel(), [
    ['apiKey', 'ACME_API_KEY', 'The key'],
    [hostileName, 'ACME_HOSTILE', hostileDescription],
    ['apiKeyAgain', 'ACME_API_KEY', 'Same variable'],
    ['noDescription', 'ACME_PLAIN', null],
  ]);
});

describe('McpBundleManifestService (F31, D197, M9 task 754)', () => {
  it('maps each credential env to user_config', async () => {
    const manifest = await buildManifest(model);

    expect(manifest.manifest_version).toBe('0.3');
    expect(manifest.user_config.ACME_API_KEY).toEqual({
      type: 'string',
      title: 'apiKey',
      description: 'The key',
      required: true,
      sensitive: true,
    });
    expect(Object.keys(manifest.user_config)).toEqual([
      'ACME_API_KEY',
      'ACME_HOSTILE',
      'ACME_PLAIN',
      'DENO_PATH',
    ]);
    expect(manifest.server.mcp_config.env.ACME_API_KEY).toBe(`\${user_config.ACME_API_KEY}`);
  });

  it('carries hostile option names and descriptions as data', async () => {
    const manifest = await buildManifest(model);

    expect(manifest.user_config.ACME_HOSTILE).toMatchObject({
      title: hostileName,
      description: hostileDescription,
    });
    expect(manifest.user_config.ACME_PLAIN?.description).toBe('noDescription');
  });

  // What a host does with a field left empty: it passes the default, or the reference itself when there is none.
  it('gives every optional field an empty default, and no required one', async () => {
    const [first, ...others] = model.client.options;
    if (first === undefined) {
      throw new Error('the fixture has no option');
    }
    const options = [{ ...first, isRequired: false }, ...others];
    const { user_config: fields } = await buildManifest({
      ...model,
      client: { ...model.client, options: options.slice(0, 2) },
    });

    expect(fields.ACME_API_KEY).toMatchObject({ required: false, default: '' });
    expect(fields.DENO_PATH).toMatchObject({ required: false, default: '' });
    expect(fields.ACME_HOSTILE).not.toHaveProperty('default');
  });

  it('asks for what else the server needs, unmasked', async () => {
    const manifest = await buildManifest(withRequiredSettings(model));

    expect(manifest.user_config).toMatchObject({
      ACME_API_KEY: { sensitive: true, required: true },
      ACME_ORG_ID: { title: 'org_id', sensitive: false, required: true },
      ACME_BASE_URL: { sensitive: false, required: true },
    });
    expect(manifest.server.mcp_config.env.ACME_ORG_ID).toBe(`\${user_config.ACME_ORG_ID}`);
  });

  it('asks for DENO_PATH', async () => {
    const manifest = await buildManifest(model);

    expect(manifest.user_config.DENO_PATH).toMatchObject({ type: 'file', required: false });
    expect(manifest.server.mcp_config.env.DENO_PATH).toBe(`\${user_config.DENO_PATH}`);
    expect(manifest.server).toMatchObject({ type: 'node', entry_point: 'dist/index.js' });
  });

  it('names the bundle after the server', async () => {
    const manifest = await buildManifest(model);

    expect(manifest.name).toBe(new McpNamingService().toServerName('acme'));
  });
});
