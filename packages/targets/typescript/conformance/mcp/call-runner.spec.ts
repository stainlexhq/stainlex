import { describe, expect, it } from 'vitest';

import type { IScenarioCall } from '../src/interfaces/i-scenario-call';
import { runCall } from './call-runner';
import type { IMcpClient } from './interfaces/i-mcp-client';
import type { IMcpContent } from './interfaces/i-mcp-content';
import type { IMcpDriverManifest } from './interfaces/i-mcp-driver-manifest';
import type { IMcpServerSession } from './interfaces/i-mcp-server-session';

const manifest: IMcpDriverManifest = {
  serverEntryPath: 'sdk/packages/mcp-server/dist/index.js',
  baseUrlVariable: 'CONFORMANCE_BASE_URL',
  codeToolName: 'execute',
  methods: [],
};

/** A session whose server has one tool, which answers with the given parts. */
function createSession(content: IMcpContent[]): IMcpServerSession {
  const client: IMcpClient = {
    connect: () => Promise.resolve(),
    listTools: () =>
      Promise.resolve({
        tools: [
          {
            name: 'execute',
            description: 'Runs code.',
            annotations: { readOnlyHint: false },
            inputSchema: { type: 'object' },
          },
          { name: 'plain', inputSchema: { type: 'object' } },
        ],
      }),
    callTool: () => Promise.resolve({ content }),
    close: () => Promise.resolve(),
  };
  return { url: null, connect: () => Promise.resolve(client), close: () => Promise.resolve() };
}

const toolCall: IScenarioCall = { target: 'execute', args: { code: '' }, mode: 'mcpCallTool' };

describe('runCall', () => {
  it('reports what a model and a client see of each tool, and null for what a tool does not say', async () => {
    const run = await runCall(createSession([]), manifest, {
      target: 'tools/list',
      mode: 'mcpListTools',
    });

    expect(run).toEqual({
      outcome: {
        result: [
          {
            name: 'execute',
            description: 'Runs code.',
            annotations: { readOnlyHint: false },
            inputSchema: { type: 'object' },
          },
          {
            name: 'plain',
            description: null,
            annotations: null,
            inputSchema: { type: 'object' },
          },
        ],
      },
    });
  });

  it('gives the text of an answer without a fault', async () => {
    const run = await runCall(
      createSession([{ type: 'text', text: '{"id":1}' }]),
      manifest,
      toolCall,
    );

    expect(run).toEqual({ outcome: { result: { id: 1 } } });
  });

  it('reports a part of an answer that is not text as a fault (P1)', async () => {
    const run = await runCall(createSession([{ type: 'image' }]), manifest, toolCall);

    expect(run.fault).toBe('execute: the answer has a part the mcp driver cannot report: image');
  });

  it('reports a file argument as a fault, since it would be sent as plain JSON (P1)', async () => {
    const file = { path: 'a.txt', name: 'a.txt', type: null, source: 'path' };
    const run = await runCall(createSession([]), manifest, {
      target: 'accounts.create',
      args: { photo: { $file: file } },
      mode: 'await',
    });

    expect(run).toEqual({
      outcome: {},
      fault: 'accounts.create: the mcp driver passes no file arguments',
    });
  });
});
