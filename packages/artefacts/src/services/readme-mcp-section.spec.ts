import { SpecPointerService } from '@stainlex/openapi';
import { ModelNamingService } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { defaultMcpServer } from '../../../targets/typescript/src/test-support/mcp-server.spec-support.js';
import { createTypeScriptWriter } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { createArtefactsModule } from '../artefacts.module.js';
import { loadAcmeFixture } from './acme-fixture.spec-support.js';

const { model } = await loadAcmeFixture();
const { readmeFileService } = createArtefactsModule(
  createTypeScriptWriter(new ModelNamingService()).languageProfile,
  new SpecPointerService(),
);

describe('the SDK README (F31, M9 task 756)', () => {
  it('adds the MCP section only when mcp_server is set', () => {
    const withMcp = readmeFileService.build({
      ...model,
      typescriptTarget: {
        target: 'typescript',
        packageName: 'acme',
        mcpServer: { ...defaultMcpServer, packageName: '@acme/$&-mcp' },
      },
    }).content;
    const withoutMcp = readmeFileService.build(model).content;

    expect(withMcp).toContain('## MCP Server');
    expect(withMcp).toContain('cursor://anysphere.cursor-deeplink/mcp/install?');
    expect(withMcp).toContain('(vscode:mcp/install?');
    expect(withMcp).toContain('https://www.npmjs.com/package/%40acme%2F%24%26-mcp');
    expect(withMcp.indexOf('## MCP Server')).toBeLessThan(withMcp.indexOf('## Installation'));
    expect(withoutMcp).not.toMatch(/mcp/iu);
  });
});
