import { isScriptOutput } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { listTypeScriptScriptOutputs } from './typescript-script-outputs.constant.js';

describe('listTypeScriptScriptOutputs (R90)', () => {
  it('names what the scripts write, and none of the files a user may put beside it', () => {
    const patterns = listTypeScriptScriptOutputs('acme_api.mcpb');
    const scriptFiles = [
      'node_modules/zod/index.js',
      'package-lock.json',
      'dist/index.js',
      '.prism.log',
      'packages/mcp-server/node_modules/zod/index.js',
      'packages/mcp-server/yarn.lock',
      'packages/mcp-server/dist/index.js',
      'packages/mcp-server/publish/package.json',
      'packages/mcp-server/acme_api.mcpb',
      'packages/mcp-server/cloudflare-worker/package-lock.json',
      'packages/mcp-server/cloudflare-worker/.wrangler/state/v3/kv/blob',
    ];
    const userFiles = [
      'src/dist/custom.ts',
      'src/yarn.lock',
      'packages/mcp-server/notes.md',
      'packages/mcp-server/mine.mcpb',
      'packages/mcp-server/cloudflare-worker/.dev.vars',
      'packages/tools/dist/index.js',
    ];

    expect(
      [...scriptFiles, ...userFiles].filter((path) =>
        isScriptOutput({ path, isDirectory: false, isLink: false }, patterns),
      ),
    ).toEqual(scriptFiles);
  });
});
