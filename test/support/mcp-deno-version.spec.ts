import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { denoPins } from '@stainlex/monitor';
import { expect, it } from 'vitest';

import { jsrPublishDenoVersion } from '../../packages/release/src/constants/jsr-publish.constant.js';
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

it('publishes to JSR with the Deno a generated MCP server installs (F39)', () => {
  expect(jsrPublishDenoVersion).toBe(mcpDenoVersions.installed);
});

/** `setup-deno` without a version installs the newest Deno 2, so the matrix would test another one after each release. */
it('runs the CI runtime matrix on the pinned Deno', () => {
  const workflow = readFileSync(
    fileURLToPath(new URL('../../.github/workflows/ci.yml', import.meta.url)),
    'utf8',
  );
  const setupStep = /uses: denoland\/setup-deno@.*\n +with:\n +deno-version: '(.+)'\n/gu;

  expect(workflow.match(/uses: denoland\/setup-deno@/gu)).toHaveLength(1);
  expect([...workflow.matchAll(setupStep)].map(([, version]) => version)).toEqual([
    `v${denoPins.version}`,
  ]);
});
