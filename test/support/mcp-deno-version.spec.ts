import { denoPins } from '@stainlex/monitor';
import { expect, it } from 'vitest';

import { mcpDenoVersions } from '../../packages/targets/typescript/src/constants/mcp-deno-version.constant.js';

/**
 * The generated MCP server's Deno and the monitor's are one (D192). They are in two packages of which neither may import
 * the other, so this holds them together.
 */
it('runs the MCP code sandbox on the minor version of Deno that is pinned and seeded', () => {
  const toMinor = (version: string): string => version.split('.').slice(0, 2).join('.');

  expect(mcpDenoVersions.minimum).toBe(toMinor(denoPins.version));
  expect(toMinor(mcpDenoVersions.installed)).toBe(mcpDenoVersions.minimum);
});
