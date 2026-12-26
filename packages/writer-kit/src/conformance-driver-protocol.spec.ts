import { describe, expect, it } from 'vitest';

import { CliBodyInput } from './enums/cli-body-input.enum.js';
import type { ICliCommandMap } from './interfaces/i-cli-command-map.js';
import type { IMcpDriverManifest } from './interfaces/i-mcp-driver-manifest.js';

/** A stub template: what a driver writes from `files(model)` and its harness reads back. */
const cliCommandMap: ICliCommandMap = {
  binaryName: 'acme',
  clientFlags: [{ option: 'api_key', flag: '--api-key' }],
  commands: [
    {
      target: 'cards.list',
      commandPath: ['cards', 'list'],
      flags: [
        { argument: 'limit', flag: '--limit', isInBody: false, isWholeBody: false, isFile: false },
      ],
      bodyInput: CliBodyInput.flags,
      streamArgument: null,
    },
    {
      target: 'cards.create',
      commandPath: ['cards', 'create'],
      flags: [],
      bodyInput: CliBodyInput.stdin,
      streamArgument: null,
    },
  ],
};

const mcpManifest: IMcpDriverManifest = {
  serverEntryPath: 'sdk/packages/mcp-server/dist/index.js',
  baseUrlVariable: 'ACME_BASE_URL',
  codeToolName: 'execute',
  methods: [],
};

describe('conformance driver protocol types (F30, F31)', () => {
  it('a CLI command map survives the JSON file a driver writes', () => {
    expect(JSON.parse(JSON.stringify(cliCommandMap))).toEqual(cliCommandMap);
    expect(cliCommandMap.commands.map(({ bodyInput }) => bodyInput)).toEqual(['flags', 'stdin']);
  });

  it('an MCP manifest survives the JSON file a driver writes', () => {
    expect(JSON.parse(JSON.stringify(mcpManifest))).toEqual(mcpManifest);
  });
});
