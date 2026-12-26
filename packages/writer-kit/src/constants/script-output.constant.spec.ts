import { describe, expect, it } from 'vitest';

import { isScriptOutput } from './script-output.constant.js';

describe('isScriptOutput (R-L)', () => {
  it.each([
    ['petstore', '/petstore', true],
    ['cmd/petstore', '/petstore', false],
    ['petstore.exe', '/petstore', false],
    ['dist/index.js', '/dist', true],
    ['src/dist/index.ts', '/dist', false],
    ['node_modules', 'node_modules', true],
    ['packages/mcp-server/node_modules/zod/index.js', 'node_modules', true],
    ['src/acme/__pycache__/x.pyc', '__pycache__', true],
    ['xstdy.log', '.stdy.log', false],
    ['packages/mcp-server/dist', '/packages/*/dist', true],
    ['packages/mcp-server/src/dist', '/packages/*/dist', false],
    ['packages/mcp-server/acme.mcpb', '/packages/*/*.mcpb', true],
  ])('%s under %s: %s', (path, pattern, expected) => {
    expect(isScriptOutput(path, ['/never', pattern])).toBe(expected);
  });
});
