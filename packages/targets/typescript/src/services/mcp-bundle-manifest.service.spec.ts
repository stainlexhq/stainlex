import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { mcpServerTemplates } from '../constants/mcp-server-templates.constant.js';
import type { IMcpbManifest } from '../interfaces/i-mcpb-manifest.js';
import {
  buildMcpFileRequest,
  withCredentialOptions,
} from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpBundleManifestService } from './mcp-bundle-manifest.service.js';
import { McpNamingService } from './mcp-naming.service.js';
import { McpRuntimeFilesService } from './mcp-runtime-files.service.js';

const runtimeFiles = new McpRuntimeFilesService(mcpServerTemplates, new McpNamingService());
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

  it('asks for DENO_PATH', async () => {
    const manifest = await buildManifest(model);

    expect(manifest.user_config.DENO_PATH).toMatchObject({ type: 'file', required: false });
    expect(manifest.server.mcp_config.env.DENO_PATH).toBe(`\${user_config.DENO_PATH}`);
    expect(manifest.server).toMatchObject({ type: 'node', entry_point: 'dist/index.js' });
  });

  it('packs the bundle by its manifest name and signs it self-signed', async () => {
    const files = await runtimeFiles.buildFiles(buildMcpFileRequest(model));
    const packScript =
      files.find(({ path }) => path.endsWith('scripts/pack-bundle'))?.content ?? '';

    expect(packScript).toContain("require('./manifest.json').name");
    expect(packScript.indexOf('mcpb pack')).toBeGreaterThan(-1);
    expect(packScript.indexOf('mcpb sign')).toBeGreaterThan(packScript.indexOf('mcpb pack'));
    expect(packScript).toContain('--self-signed');
  });

  it('names the bundle after the server', async () => {
    const manifest = await buildManifest(model);

    expect(manifest.name).toBe(new McpNamingService().toServerName('acme'));
  });
});
