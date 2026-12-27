import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { defaultMcpServer } from '../test-support/mcp-server.spec-support.js';
import {
  buildAcmeFixtureModel,
  typeScriptWriter,
} from '../test-support/sdk-pipeline.spec-support.js';

describe('McpCheckCommandService (F31, M9 task 765)', () => {
  let model: ISdkModel;
  let mcpModel: ISdkModel;

  beforeAll(async () => {
    model = await buildAcmeFixtureModel();
    mcpModel = {
      ...model,
      typescriptTarget: {
        target: 'typescript',
        packageName: 'acme',
        mcpServer: defaultMcpServer,
      },
    };
  });

  it('type-checks the MCP server in build', () => {
    const commands = typeScriptWriter.resolveCheckCommands(mcpModel);

    expect(commands.slice(0, 2)).toEqual(typeScriptWriter.resolveCheckCommands(model));
    expect(commands.slice(2).map(({ step, command, args }) => [step, command, ...args])).toEqual([
      [
        'lint',
        'typescript/bin/tsc',
        '-p',
        '{{checkedSdkPath}}/tsconfig.build.json',
        '--noCheck',
        '--outDir',
        'node_modules/acme/dist',
        '--typeRoots',
        '../node_modules/@types',
        '--types',
        'node',
      ],
      ['lint', 'typescript/bin/tsc', '-p', 'mcp-server/tsconfig.json'],
      ['test', 'list-mcp-tools.cjs'],
    ]);
  });

  it('copies only the manifest of the SDK and the server, and installs neither Deno nor the bundler', () => {
    const [, , command] = typeScriptWriter.resolveCheckCommands(mcpModel);
    const { copies = [], packages = {} } = command?.workspace ?? {};

    expect(copies).toEqual([
      { from: 'package.json', to: 'node_modules/acme/package.json' },
      { from: 'packages/mcp-server', to: 'mcp-server' },
    ]);
    expect(Object.keys(packages)).toEqual(
      expect.arrayContaining(['@modelcontextprotocol/sdk', 'typescript', '@types/node']),
    );
    expect(Object.keys(packages)).not.toEqual(expect.arrayContaining(['deno']));
    expect(Object.keys(packages)).not.toEqual(expect.arrayContaining(['@anthropic-ai/mcpb']));
  });

  it('does not start a server with both tools off, which the build refuses with MCP/NoToolsEnabled', () => {
    const mcpServer = { ...defaultMcpServer, isCodeToolEnabled: false, isDocsToolEnabled: false };
    const commands = typeScriptWriter.resolveCheckCommands({
      ...model,
      typescriptTarget: { target: 'typescript', packageName: 'acme', mcpServer },
    });

    expect(commands.slice(2).map(({ step }) => step)).toEqual(['lint', 'lint']);
  });

  it('has only the commands of the SDK without mcp_server', () => {
    const commands = typeScriptWriter.resolveCheckCommands(model);

    expect(commands).toHaveLength(2);
    expect(commands.every(({ workspace }) => workspace === undefined)).toBe(true);
  });
});
