import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import type { IDriverInput } from '../src/interfaces/i-driver-input';
import type { IDriverReport } from '../src/interfaces/i-driver-report';
import type { IModeRun } from '../src/interfaces/i-mode-run';
import { runCall } from './call-runner';
import type { IMcpDriverManifest } from './interfaces/i-mcp-driver-manifest';
import type { IMcpServerLaunch } from './interfaces/i-mcp-server-launch';
import { failAfter, openHttpSession, openStdioSession } from './server-session';

/** The fixture root: the driver is compiled to `<root>/build/conformance/mcp/driver.js`. */
const fixtureRoot = resolve(__dirname, '..', '..', '..');

/** How long a run may take, in milliseconds: less than the harness's 60 s, which would end it without the log. */
const runLimitMs = 50_000;

/**
 * Says how the server is started for one scenario.
 *
 * @param manifest - the server's entry point and base URL variable.
 * @param input - the scenario's server options, and the scripted server that stands in for the API.
 * @param log - gets the server's stderr lines.
 * @returns Node's arguments, and the scenario's environment with the API's address and the Deno that the fixture's
 *   preparation found.
 */
function planLaunch(
  manifest: IMcpDriverManifest,
  input: IDriverInput,
  log: string[],
): IMcpServerLaunch {
  const inherited = Object.entries(process.env).flatMap(([name, value]) =>
    value === undefined ? [] : [[name, value] as const],
  );

  return {
    args: [
      '--require',
      join(__dirname, 'start-probe.js'),
      join(fixtureRoot, manifest.serverEntryPath),
      ...(input.mcpServerOptions ?? []),
    ],
    environment: {
      ...Object.fromEntries(inherited),
      DENO_PATH: readFileSync(join(fixtureRoot, 'build', 'deno-path.txt'), 'utf8').trim(),
      [manifest.baseUrlVariable]: input.serverOrigin,
    },
    log,
  };
}

/**
 * The MCP conformance driver's entry: starts the fixture's generated MCP server, runs one scenario's calls against it
 * and writes the report (F31, M9 task 762).
 *
 * @remarks
 * - `argv[2]` is the transport, `argv[3]` the input and `argv[4]` the report.
 * - The server is ended in a `finally`, whatever a call does.
 * - `logs` are the server's stderr lines and the start probe's; the report has them when the scenario captures logs.
 * - The server is told the scripted server's address, so no origin is rewritten and none is reported. A fixture's own
 *   host ends in `.invalid`, which never resolves.
 *
 * @param log - gets the server's stderr lines.
 */
async function runDriver(log: string[]): Promise<void> {
  const [, , transport, inputPath, reportPath] = process.argv;

  if (inputPath === undefined || reportPath === undefined) {
    throw new Error('usage: driver.js <stdio|http> <input.json> <report.json>');
  }

  const input = JSON.parse(readFileSync(inputPath, 'utf8')) as IDriverInput;
  const manifest = JSON.parse(
    readFileSync(join(fixtureRoot, 'conformance', 'mcp-manifest.json'), 'utf8'),
  ) as IMcpDriverManifest;
  const launch = planLaunch(manifest, input, log);
  const session = await (transport === 'http' ? openHttpSession(launch) : openStdioSession(launch));
  const runs: IModeRun[] = [];

  try {
    for (const call of input.calls) {
      runs.push(await runCall(session, manifest, call));
    }
  } finally {
    await session.close();
  }

  const report: IDriverReport = {
    outcomes: runs.map(({ outcome }) => outcome),
    requestedOrigins: [],
    refusedOrigins: [],
    faults: [
      ...(Object.keys(input.clientOptions).length === 0
        ? []
        : ['the MCP server reads its client options from the environment: use client.env']),
      ...runs.flatMap(({ fault }) => fault ?? []),
    ],
    logs: input.captureLogs === true ? log : [],
  };

  writeFileSync(reportPath, JSON.stringify(report));
}

const serverLog: string[] = [];

// A rejection is left unhandled on purpose: Node prints it and exits with 1, and the harness reports both.
void Promise.race([runDriver(serverLog), failAfter(runLimitMs, serverLog)]);
