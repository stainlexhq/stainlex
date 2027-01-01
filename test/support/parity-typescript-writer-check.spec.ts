import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptWriterCheck } from '../parity/typescript-writer-check.js';

const directory = mkdtempSync(join(tmpdir(), 'stainlex-parity-writer-check-'));

/** A spec of one read route. */
const specText = `openapi: 3.1.0
info: { title: Acme, version: 1.0.0 }
paths:
  /status:
    get:
      responses:
        '200':
          description: OK
          content: { application/json: { schema: { type: object, properties: { ok: { type: boolean } } } } }
`;

/** A config whose TypeScript SDK has an MCP server, as isaacus's does. */
const configText = `organization: { name: acme, docs: https://docs.acme.example, contact: dev@acme.example }
environments: { production: https://api.acme.example }
resources:
  status: { methods: { retrieve: get /status } }
targets:
  typescript:
    package_name: acme
    options: { mcp_server: { package_name: acme-mcp } }
`;

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe('the TypeScript writer check of the parity fixtures (F46)', () => {
  it("isaacus-typescript-3c85fd30: compiles the baseline's tests with the SDK's own command alone, not with the MCP server's, which run in a folder of their own", async () => {
    const configPath = join(directory, 'stainless.yml');
    const specPath = join(directory, 'openapi.yml');
    writeFileSync(configPath, configText);
    writeFileSync(specPath, specText);

    const { checkCommands } = await createTypescriptWriterCheck(configPath, specPath, null);

    expect(checkCommands).toHaveLength(1);
    expect(checkCommands[0]?.args).toContain('--noEmit');
    expect(checkCommands.flatMap(({ args }) => args).join(' ')).not.toMatch(
      /mcp-server|checkedSdkPath/,
    );
  });
});
