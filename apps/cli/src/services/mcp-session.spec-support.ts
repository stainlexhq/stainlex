import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { type CallToolResult, Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createStainlexCore, type IStainlexCore } from '@stainlex/core';
import { FakeClock } from '@stainlex/monitor/test-support';
import { vi } from 'vitest';

import type { ExitCode } from '../enums/exit-code.enum.js';
import type { IMcpToolInput } from '../interfaces/i-mcp-tool-input.js';
import { CliProgramService } from './cli-program.service.js';
import { CapturingReporter, FakeHostProcess } from './cli-program.spec-support.js';
import { ExitCodeService } from './exit-code.service.js';
import { McpServerService } from './mcp-server.service.js';

/** A running `stainlex mcp` over the real pipeline, with a client connected in memory. */
export interface IMcpAcceptanceSession {
  readonly client: Client;
  /** Calls one tool and returns its result, `isError` ones included. */
  call(name: string, input?: IMcpToolInput): Promise<CallToolResult>;
  /** Ends the session as a client that leaves does, and returns the server's exit code. */
  close(): Promise<ExitCode>;
}

/** Where a result says it left a document that is too long to answer with. */
const spilledFilePattern = / so it is in (?<file>.+?) while this server runs\./u;

/** How long one tool call may take: a build of three targets on a machine other lanes load. */
const callTimeoutMs = 600_000;

/**
 * The least each tool needs, beyond what the workspace holds; a tool left out here takes no input at all.
 */
export const minimalInputs: Readonly<Record<string, IMcpToolInput>> = {
  spec: { transformed: true },
  explain: { subject: 'targets.node' },
  diff: { base: 'HEAD~1' },
  preview: { base: 'HEAD~1' },
  adopt: { repo: '.', frozenAt: '2026-11-13T09:00:00Z' },
  conformance: { target: 'typescript', scenario: ['f11-acceptance-1'] },
  monitor_init: { target: 'github' },
  monitor_import_runscope: { files: ['runscope-tests.json'] },
  monitor_bundle: { target: 'cloudflare-workers' },
  monitor_explain: { report: 'monitor-report.json' },
  monitor_dashboard: { history: 'history', out: 'site' },
  postman_push: { collection: '12-abc', dryRun: true },
};

/**
 * Adds what the monitor tools read to a workspace: a check, a run report and a Runscope export.
 *
 * @param directory - the workspace.
 * @param runscopeTests - the Runscope export to copy in.
 */
export function addMonitorFiles(directory: string, runscopeTests: string): void {
  mkdirSync(join(directory, 'monitors'), { recursive: true });
  writeFileSync(
    join(directory, 'monitors', 'health.monitor.yml'),
    [
      'name: health',
      'description: The API answers.',
      'steps:',
      '  - name: health',
      '    request: { method: GET, url: "{{env.API_BASE_URL}}/health" }',
      '    assert: [{ source: status, is: equals, value: 200 }]',
      '',
    ].join('\n'),
  );
  const report = {
    schemaVersion: 1,
    label: 'ci',
    startedAt: '2026-12-11T00:00:00.000Z',
    finishedAt: '2026-12-11T00:00:01.000Z',
    isFailing: false,
    checks: [],
    notifications: [],
    diagnostics: [],
  };
  writeFileSync(join(directory, 'monitor-report.json'), JSON.stringify(report));
  writeFileSync(join(directory, 'runscope-tests.json'), readFileSync(runscopeTests));
}

/**
 * Starts `stainlex mcp --cwd <directory>` in memory over the pipeline `main.ts` builds, with a fixed clock and
 * randomness.
 *
 * @param directory - the workspace every tool runs in.
 * @param flags - the server's other flags.
 * @param adaptCore - replaces parts of each pipeline, for a call that must not reach the network.
 */
export async function startAcceptanceSession(
  directory: string,
  flags: readonly string[] = [],
  adaptCore: (core: IStainlexCore) => IStainlexCore = (core) => core,
): Promise<IMcpAcceptanceSession> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const transportSpy = vi
    .spyOn(McpServerService.prototype, 'createTransport')
    .mockReturnValue(serverSide);
  const finished = new CliProgramService(
    (startDirectory) =>
      adaptCore(
        createStainlexCore({
          startDirectory,
          clock: new FakeClock(new Date('2026-12-25T10:00:00.000Z')),
          random: { nextFloat: () => 0.5 },
        }),
      ),
    new CapturingReporter(),
    new ExitCodeService(),
    new FakeHostProcess(),
    // Started elsewhere, so a tool that used the launch directory instead of `--cwd` would find nothing.
  ).run(['node', 'stainlex', 'mcp', '--cwd', directory, ...flags], join(directory, '..'));
  const client = new Client({ name: 'stainlex-acceptance', version: '0.0.0' });
  await client.connect(clientSide);
  transportSpy.mockRestore();
  return {
    client,
    call: (name, input = minimalInputs[name] ?? {}) =>
      client.callTool({ name, arguments: { ...input } }, { timeout: callTimeoutMs }),
    close: async (): Promise<ExitCode> => {
      await client.close();
      return finished;
    },
  };
}

/** The texts of a result, each long one read from the file that holds it; call it while the server runs. */
export function readTexts(result: CallToolResult): readonly string[] {
  return result.content.map((block) => {
    const text = block.type === 'text' ? block.text : '';
    const file = spilledFilePattern.exec(text)?.groups?.file;
    return file === undefined ? text : readFileSync(file, 'utf8');
  });
}

/** A result's exit code. */
export function readExitCode(result: CallToolResult): unknown {
  return result._meta?.['stainlex/exitCode'];
}
