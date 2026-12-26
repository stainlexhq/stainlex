import { describe, expect, it } from 'vitest';

import { CliBodyInput } from './enums/cli-body-input.enum.js';
import { McpDriverTransport } from './enums/mcp-driver-transport.enum.js';
import { McpScenarioStepKind } from './enums/mcp-scenario-step-kind.enum.js';
import type { ICliCommandMap } from './interfaces/i-cli-command-map.js';
import type { IMcpDriverManifest } from './interfaces/i-mcp-driver-manifest.js';
import type { IMcpScenarioStep } from './interfaces/i-mcp-scenario-step.js';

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
  serverCommand: ['node', 'packages/mcp-server/dist/index.js'],
  transport: McpDriverTransport.stdio,
  codeToolName: 'execute',
  docsToolName: 'search_docs',
  methods: [],
};

const mcpSteps: IMcpScenarioStep[] = [
  {
    kind: McpScenarioStepKind.listTools,
    toolName: null,
    argumentsJson: null,
    expectedText: null,
    expectedError: null,
  },
  {
    kind: McpScenarioStepKind.callTool,
    toolName: 'execute',
    argumentsJson: '{"code":"async function run(client) {}"}',
    expectedText: 'ok',
    expectedError: null,
  },
];

describe('conformance driver protocol types (F30, F31)', () => {
  it('a CLI command map survives the JSON file a driver writes', () => {
    expect(JSON.parse(JSON.stringify(cliCommandMap))).toEqual(cliCommandMap);
    expect(cliCommandMap.commands.map(({ bodyInput }) => bodyInput)).toEqual(['flags', 'stdin']);
  });

  it('an MCP manifest and its steps survive the JSON files a driver writes', () => {
    expect(JSON.parse(JSON.stringify(mcpManifest))).toEqual(mcpManifest);
    expect(JSON.parse(JSON.stringify(mcpSteps))).toEqual(mcpSteps);
    expect(mcpManifest.transport).toBe('stdio');
    expect(mcpSteps.map(({ kind }) => kind)).toEqual(['listTools', 'callTool']);
  });
});
