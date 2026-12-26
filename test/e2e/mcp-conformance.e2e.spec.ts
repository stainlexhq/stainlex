import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  auditedContractRows,
  ContractRow,
  createStainlexCore,
  CryptoRandom,
  defaultConformanceDirectories,
  type IConformanceDirectories,
  type IConformanceReport,
  ScenarioOutcomeKind,
  SystemClock,
} from '@stainlex/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  offlineInstallEnvironment,
  repositoryRoot,
  resolveSuiteScratchRoot,
} from './e2e-support.js';
import { buildMcpFixtureSdk, isMcpInstallSkipped } from './mcp-server-support.js';
import { replaceOnce } from '../support/replace-once.mts';

/**
 * The generated MCP server's conformance (F31, M9 tasks 762, 763 and 773): the `mcp` driver starts the compiled server
 * over stdio and over HTTP and runs each scenario of the `mcp` row against it, first on the shipped fixtures, then on
 * three real APIs. Offline: pnpm installs from the seeded store, and code runs in the seeded Deno.
 */

const scratchRoot = resolveSuiteScratchRoot('mcp-conformance');

/** How long one run may take: each fixture's SDK, server and driver are compiled once. */
const conformanceTimeoutMs = 900_000;

/** Runs the scenarios of the given directories against the `mcp` driver. */
async function runMcpConformance(
  directories: IConformanceDirectories,
  scenarioPatterns: readonly string[] | null,
): Promise<IConformanceReport> {
  const core = createStainlexCore({
    clock: new SystemClock(),
    random: new CryptoRandom(),
    conformanceDirectories: {
      ...directories,
      builtFixturesDirectory: join(scratchRoot, 'built'),
    },
  });
  try {
    return await core.runConformance({
      target: 'mcp',
      scenarioPatterns: scenarioPatterns === null ? null : [...scenarioPatterns],
      runtime: null,
      isIsolated: true,
      buildVariant: null,
    });
  } finally {
    await core.stop();
  }
}

/** The ids of the results with one outcome, without the build variant. */
const listIds = ({ results }: IConformanceReport, outcome: ScenarioOutcomeKind): string[] =>
  results
    .filter((result) => result.row === ContractRow.mcp && result.outcome === outcome)
    .map(({ id }) => id.replace('@mcp/', ' '));

/** The scenarios of the row that send plain HTTP requests, which a server over stdio does not take. */
const httpScenarios: readonly string[] = [
  'mcp-http-callers',
  'mcp-http-health',
  'mcp-oauth-metadata',
];

/** Every scenario of the row, in path order: one whose file is lost is missed here. */
const mcpScenarios: readonly string[] = [
  'mcp-allowed-method',
  'mcp-blocked-by-config',
  'mcp-blocked-method',
  'mcp-docs-hit',
  'mcp-endpoint-tools-tag',
  'mcp-endpoint-tools',
  'mcp-execute-api-error',
  'mcp-execute-list',
  'mcp-execute-pages',
  'mcp-execute-retries',
  'mcp-get-methods',
  'mcp-hosted-alias',
  'mcp-http-callers',
  'mcp-http-health',
  'mcp-list-tools',
  'mcp-oauth-metadata',
];

/** The runs that must pass: each scenario over HTTP, and over stdio but for those that need HTTP. */
const passingScenarioIds: readonly string[] = mcpScenarios.flatMap((id) => [
  ...(httpScenarios.includes(id) ? [] : [`${id} stdio`]),
  `${id} http`,
]);

/** Every result that failed, with why. */
const listFailures = ({ results }: IConformanceReport): string[] =>
  results
    .filter(({ outcome }) => outcome === ScenarioOutcomeKind.fail)
    .map(({ failures, id }) => `${id}: ${failures.join('; ')}`);

/** The petstore's models that its shared `Pet` uses, as the config lists them. */
const petModels = ['Category', 'Tag'].map(
  (name) => `      ${name.toLowerCase()}: "#/components/schemas/${name}"\n`,
);

/** The line of the petstore's config that shares `Pet`. */
const petModel = '      pet: "#/components/schemas/Pet"\n';

/**
 * A real API: its fixture under `test/fixtures/openapi/`, its spec, and the changes its config needs here. The
 * petstore shares `Pet` without the models it uses, which is an error (`Model/SharedUsesUnshared`). Honcho names the
 * target `node`, which the driver's overlay would add a second `typescript` beside.
 */
const realApis: ReadonlyArray<readonly [string, string, ReadonlyArray<readonly [string, string]>]> =
  [
    [
      'petstore-v3',
      'openapi.json',
      [
        ...petModels.map((line) => [line, ''] as const),
        [petModel, `${petModel}${petModels.join('')}`],
      ],
    ],
    ['spotify', 'openapi.yml', []],
    ['honcho', 'openapi.json', [['\n  node:\n', '\n  typescript:\n']]],
  ];

/** Copies the real APIs to where the runner reads fixtures from. */
function stageRealApis(): string {
  const fixturesDirectory = join(scratchRoot, 'fixtures');
  for (const [name, specFile, replacements] of realApis) {
    const source = join(repositoryRoot, 'test/fixtures/openapi', name);
    const target = join(fixturesDirectory, name);
    mkdirSync(join(target, '.stainless'), { recursive: true });
    cpSync(join(source, specFile), join(target, specFile));
    const config = replacements.reduce(
      (text, [from, to]) => replaceOnce(text, from, to),
      readFileSync(join(source, 'stainless.yml'), 'utf8'),
    );
    writeFileSync(join(target, 'stainless.yml'), config);
    writeFileSync(
      join(target, '.stainless/workspace.json'),
      JSON.stringify({
        openapi_spec: `../${specFile}`,
        stainless_config: '../stainless.yml',
        targets: { typescript: { output_path: '../out' } },
      }),
    );
  }
  return fixturesDirectory;
}

describe.skipIf(isMcpInstallSkipped)('the conformance of the generated MCP server (F31)', () => {
  beforeAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
    for (const [name, value] of Object.entries(offlineInstallEnvironment)) {
      vi.stubEnv(name, value);
    }
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(scratchRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  it(
    'passes every scenario of its row over stdio and HTTP, and gives the others their reason',
    async () => {
      const report = await runMcpConformance(defaultConformanceDirectories, null);

      expect(listFailures(report)).toEqual([]);
      expect(report.isFailing).toBe(false);
      expect(report.uncoveredRows).toEqual([]);
      expect(listIds(report, ScenarioOutcomeKind.notApplicable)).toEqual(
        httpScenarios.map((id) => `${id} stdio`),
      );
      expect(listIds(report, ScenarioOutcomeKind.pass)).toEqual(passingScenarioIds);
      expect(report.exceptedRows).toEqual(
        auditedContractRows.filter((row) => row !== ContractRow.mcp),
      );
      const others = report.results.filter(({ row }) => row !== ContractRow.mcp);
      expect(new Set(others.map(({ outcome }) => outcome))).toEqual(
        new Set([ScenarioOutcomeKind.notApplicable]),
      );
    },
    conformanceTimeoutMs,
  );

  it(
    'passes on petstore-v3, Spotify and Honcho over stdio and HTTP',
    async () => {
      const report = await runMcpConformance(
        {
          ...defaultConformanceDirectories,
          scenariosDirectory: join(repositoryRoot, 'test/fixtures/conformance/mcp-real-apis'),
          fixturesDirectory: stageRealApis(),
        },
        ['mcp/*'],
      );

      expect(listFailures(report)).toEqual([]);
      expect(new Set(report.results.map(({ fixture }) => fixture))).toEqual(
        new Set(realApis.map(([name]) => name)),
      );
      expect(report.results.map(({ outcome }) => outcome)).toEqual(
        report.results.map(() => ScenarioOutcomeKind.pass),
      );
    },
    conformanceTimeoutMs,
  );

  it(
    'mcp-no-tools: a server with both tools off fails the build',
    async () => {
      const codes = await buildMcpFixtureSdk(
        join(scratchRoot, 'no-tools'),
        ', options: { mcp_server: { enable_code_tool: false, enable_docs_tool: false } }',
      );

      // The first is raised for every `mcp_server` until task 740; then assert the failing exit too.
      expect([...codes].sort()).toEqual(['Config/NotYetHonoured', 'MCP/NoToolsEnabled']);
    },
    conformanceTimeoutMs,
  );
});
