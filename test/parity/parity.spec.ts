import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { ChildProcessService, childProcessKillGraceMs, EnvService } from '@stainlex/core';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createMockServerModule, type IMockServerHandle } from '@stainlex/mock-server';
import { RecordingProxy } from '@stainlex/migrate';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it, type TestContext, vi } from 'vitest';

import { adaptations } from './anthropic-0.85.0/adaptations.js';
import { parityCases } from './anthropic-0.85.0/cases.js';
import reference from './anthropic-0.85.0/reference.json' with { type: 'json' };
import { CompileRunner } from './compile-runner.js';
import type { Milestone } from './enums/milestone.enum.js';
import { ParityCaseKind } from './enums/parity-case-kind.enum.js';
import type { ParityCase } from './parity-case.js';
import { ParityCaseRunner } from './parity-case-runner.js';
import { currentMilestone, isReachedBy, milestoneOrder } from './parity-milestone.js';
import { childTimeoutMs, ParityWorkspace } from './parity-workspace.js';
import { SurfaceCheck } from './enums/surface-check.enum.js';
import { SurfaceFixRowsRemainException } from './exceptions/surface-fix-rows-remain.exception.js';
import { SurfaceDiffRunner } from './surface-diff-runner.js';
import { SurfaceRunner } from './surface-runner.js';
import { sdkEnvironmentVariables, WireRunner } from './wire-runner.js';

/**
 * The real-SDK parity check (parity gate plan, D26): `@anthropic-ai/sdk` 0.85.0 against the SDK
 * stainlex generates from the same spec, run by `pnpm test:parity` and never by `pnpm check`.
 *
 * One run: apply the adaptations due at the current milestone to copies of the spec and the derived
 * config, build them with the real CLI (its generated tests run against Prism), compile the generated
 * SDK, start Prism on the unadapted spec and the recording proxy in front of it, then run every case.
 * A case due at or before the current milestone must pass. A later case must fail, and fails the run
 * with "promote this case" when it passes. A case that needs the real Stainless config is skipped.
 */

/** The reference's directory, which holds its derived configs and committed expectations. */
const referenceDirectory = fileURLToPath(new URL('./anthropic-0.85.0/', import.meta.url));

/**
 * The SHA-256 of the M3 TS `surface-differences.json`, pinned before task 629 added the Python and
 * Go sections to the full derivation, so those sections provably leave the TS list unchanged.
 *
 * Re-pinned 2026-12-05 (task 639 TS round 4b; 1593 to 1614 rows, 29 added, 8 removed, none reclassed): the list
 * gains AN's `BaseAnthropic` split, 28 rows classed as measured version differences (`client-base-split`,
 * `client-base-split-heritage`, `client-base-split-references`; re-pinned 2026-12-06 when review fix 1 moved the
 * `bases` row to its own rule), and
 * `Anthropic#apiKeyAuth`, a config input (the derived config has one security scheme, so the client sends its
 * header inline, H-M7 9); it loses `ClientOptions#environment` (one environment writes no option, H-M7 10) and
 * the seven `BaseAnthropic#…` member rows the split carried.
 *
 * Re-pinned 2026-12-06 (M7 parity round 5; 1614 to 1611 rows, 3 removed, none added or reclassed): a nullable
 * component is declared without `null` and each `$ref` use of it takes it (typescript output observed 2, AN-M7 9),
 * so the three `nullable-model-alias` rows (`BetaIterationsUsage`, `BetaUsage#iterations`,
 * `BetaMessageDeltaUsage#iterations`) go, and the rule with them.
 */
const m3SurfaceDifferencesSha256 =
  '60324807e70c1464a293ba4ec39bb7a92fa2b6537f74488cdd835c8cdc248eef';

/** The targets the full derivation configures, all enabled and all written. */
const derivedTargets = ['typescript', 'python', 'go'];

/** Extra time beyond the children's own limits, so a hung build fails as a child timeout. */
const caseMarginMs = 30_000;

/** Set-up runs two children (the build, then the compile) and starts Prism. */
const setupTimeoutMs = 2 * childTimeoutMs + caseMarginMs;

/** One case: at most one refusal build, or a wire case whose retries back off for seconds. */
const caseTimeoutMs = childTimeoutMs + caseMarginMs;

/**
 * The compile case runs two children: the full derivation's build, then `tsc`. The surface diff case
 * shares that build, and may be the one that starts it.
 */
const compileCaseTimeoutMs = 2 * childTimeoutMs + caseMarginMs;

/**
 * The time limit of one case's test.
 *
 * @param parityCase - the case.
 * @returns the longer limit for a case that builds the full derivation, or the usual one.
 */
function timeoutOf(parityCase: ParityCase): number {
  return parityCase.kind === ParityCaseKind.compile || 'rules' in parityCase
    ? compileCaseTimeoutMs
    : caseTimeoutMs;
}

/**
 * Says whether an error is one a case that is not due may fail with. Most cases may fail any way;
 * the surface parity case may fail only by not being at parity yet, so a broken harness, or a list
 * that differs on another OS, never hides as an expected failure.
 *
 * @param parityCase - the case.
 * @param error - what its run threw.
 * @returns `true` when the failure is the expected one.
 */
function isExpectedFailure(parityCase: ParityCase, error: unknown): boolean {
  const isParityCase =
    'check' in parityCase && parityCase.check === SurfaceCheck.publicSurfaceParity;
  return !isParityCase || error instanceof SurfaceFixRowsRemainException;
}

/**
 * Asks the operating system for a free localhost port.
 *
 * @returns the port, already released.
 */
async function findFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') {
    throw new Error('no TCP address was assigned');
  }
  return address.port;
}

/**
 * Names a milestone's group with its tally, so the verbose report reads as the roadmap.
 *
 * @param milestone - the milestone.
 * @param cases - its cases.
 * @returns the group's title.
 */
function describeMilestone(milestone: Milestone, cases: readonly ParityCase[]): string {
  const skipped = cases.filter((parityCase) => parityCase.needsRealConfig).length;
  const status = isReachedBy(milestone) ? 'must pass' : 'expected failures';
  return `${milestone} (${status}): ${String(cases.length - skipped)} cases, plus ${String(skipped)} skipped (need the real config)`;
}

describe(`parity: @anthropic-ai/sdk 0.85.0 at ${currentMilestone}`, () => {
  const workspace = new ParityWorkspace('anthropic-0.85.0', reference);
  const { mockServer } = createMockServerModule(
    new ChildProcessService(new EnvService(), childProcessKillGraceMs),
  );
  let prism: IMockServerHandle | null = null;
  let proxy: RecordingProxy | null = null;
  let caseRunner: ParityCaseRunner | null = null;

  /**
   * Returns the case runner, which exists once set-up has succeeded.
   *
   * @returns the runner.
   */
  function requireCaseRunner(): ParityCaseRunner {
    if (caseRunner === null) {
      throw new Error('The parity set-up did not finish; see the beforeAll failure.');
    }
    return caseRunner;
  }

  /**
   * Runs a case that is due, and records the note it returns on its test, where the verbose report
   * prints it.
   *
   * @param parityCase - the case.
   * @param annotate - the test's annotate function.
   */
  async function runDueCase(
    parityCase: ParityCase,
    annotate: TestContext['annotate'],
  ): Promise<void> {
    const note = await requireCaseRunner().run(parityCase);
    if (note !== null) {
      await annotate(note);
    }
  }

  /**
   * Runs a case that is not due yet, and fails if it holds, or if it fails other than the way a
   * case not yet due may ({@link isExpectedFailure}).
   *
   * @param parityCase - the case.
   */
  async function runAsExpectedFailure(parityCase: ParityCase): Promise<void> {
    const failure = await requireCaseRunner()
      .run(parityCase)
      .then(
        () => null,
        (error: unknown) => error ?? new Error(`${parityCase.id} threw nothing to report.`),
      );
    if (failure === null) {
      throw new Error(
        `${parityCase.id} passed, but it is due at ${parityCase.dueAt} and stainlex is at ${currentMilestone}: promote this case.`,
      );
    }
    if (!isExpectedFailure(parityCase, failure)) {
      throw failure instanceof Error
        ? failure
        : new Error(`${parityCase.id} threw a non-error: ${JSON.stringify(failure)}`);
    }
  }

  beforeAll(async () => {
    for (const name of sdkEnvironmentVariables) {
      vi.stubEnv(name, undefined);
    }
    workspace.prepare(adaptations.filter((adaptation) => !isReachedBy(adaptation.removedAt)));
    const adaptedBuild = await workspace.buildAdapted();
    const generatedSdk = adaptedBuild.exitCode === 0 ? await workspace.loadGeneratedSdk() : null;
    prism = await mockServer.start(workspace.referenceSpecPath, await findFreePort());
    proxy = new RecordingProxy(new URL(prism.baseUrl));
    const proxyBaseUrl = await proxy.listen(await findFreePort());
    const wireRunner = new WireRunner({
      proxy,
      proxyBaseUrl,
      unreachableBaseUrl: `http://127.0.0.1:${String(await findFreePort())}`,
      generatedSdk,
    });
    const surfaceRunner = new SurfaceRunner(workspace);
    caseRunner = new ParityCaseRunner(
      {
        wire: wireRunner,
        surface: surfaceRunner,
        surfaceDiff: new SurfaceDiffRunner(workspace, surfaceRunner),
        compile: new CompileRunner(workspace),
      },
      workspace,
      adaptedBuild,
    );
  }, setupTimeoutMs);

  // The hook outlives a child's SIGTERM grace, and each stop runs even if the one before it rejects.
  afterAll(async () => {
    try {
      await proxy?.close();
    } finally {
      try {
        await prism?.stop();
      } finally {
        await workspace.stopChildProcesses();
        vi.unstubAllEnvs();
      }
    }
  }, caseTimeoutMs);

  for (const milestone of milestoneOrder) {
    const milestoneCases = parityCases.filter((parityCase) => parityCase.dueAt === milestone);
    describe(describeMilestone(milestone, milestoneCases), () => {
      for (const parityCase of milestoneCases) {
        if (parityCase.needsRealConfig) {
          it.skip(`${parityCase.id} (needs the real Stainless config)`, () => undefined);
        } else if (isReachedBy(milestone)) {
          it(
            parityCase.id,
            ({ annotate }) => runDueCase(parityCase, annotate),
            timeoutOf(parityCase),
          );
        } else {
          it(
            `${parityCase.id} (expected failure)`,
            () => runAsExpectedFailure(parityCase),
            timeoutOf(parityCase),
          );
        }
      }
    });
  }
});

// No build and no Prism: these read only the committed files, so they run without the heavy set-up.
describe('the derived config of @anthropic-ai/sdk 0.85.0 (task 629)', () => {
  it('loads the derived config with no undocumented key', () => {
    const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const configPath = join(referenceDirectory, 'compile.stainless.yml');
    const document = configModule.configLoaderService.load(configPath, collector);
    const config = configModule.configValidationService.validate(document, collector);
    configModule.unhonouredKeyReportService.report({
      document,
      enabledTargets: derivedTargets,
      shippedTargets: derivedTargets,
      collector,
    });
    const undocumentedKeys = collector
      .list()
      .filter(({ code }) => code === 'Config/UndocumentedKey')
      .map(({ location }) => location.config?.keyPath);
    expect(undocumentedKeys).toEqual([]);
    expect(Object.keys(config?.targets ?? {})).toEqual(derivedTargets);
  });

  it('keeps the M3 TS surface-differences.json byte-identical', () => {
    const bytes = readFileSync(join(referenceDirectory, 'surface-differences.json'));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(m3SurfaceDifferencesSha256);
  });
});
