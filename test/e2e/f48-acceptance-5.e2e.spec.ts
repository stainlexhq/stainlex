import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  createScriptedServer,
  ScriptedAction,
} from '../../packages/monitor/src/test-support/monitor.spec-support.js';
import { repositoryRoot, runCli, testTimeoutMs } from './e2e-support.js';

/**
 * F48 acceptance 5 (M15 task 985): `matchesSchema` catches a response field that drifted from the spec. The spec
 * declares `owner.id` a string; the scripted server returns a number, and the run fails naming the JSON pointer.
 */

/** One assertion result in the JSON run report. */
interface IDriftAssertion {
  description: string;
  status: string;
  expected: string;
  actual: string;
}

/** One step in the JSON run report. */
interface IDriftStep {
  assertions: IDriftAssertion[];
}

/** One check in the JSON run report. */
interface IDriftCheck {
  name: string;
  status: string;
  steps: IDriftStep[];
}

/** How one drift run ended: the CLI's exit code and its parsed JSON report. */
interface IDriftRun {
  exitCode: number | null;
  report: IDriftReport;
}

/** The part of the JSON run report this spec reads. */
interface IDriftReport {
  isFailing: boolean;
  checks: IDriftCheck[];
}

const fixtureRoot = join(repositoryRoot, 'test/fixtures/monitor/drift');
const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-f48-acceptance-5-'));
const scriptedServer = createScriptedServer();
/** The one step of each check; a failed step ends its check, so each step kind gets its own. */
const stepLines: Readonly<Record<string, readonly string[]>> = {
  'raw-request': ['  - request:', '      method: GET', '      path: /accounts/a1'],
  'sdk-call': ['  - call: accounts.retrieve', '    with:', '      account_id: a1'],
};
const stopServers: Array<() => Promise<void>> = [];

afterAll(async () => {
  await Promise.all(stopServers.map((stop) => stop()));
  rmSync(scratchDirectory, { recursive: true, force: true });
});

/** Starts a scripted server whose account endpoint returns the given owner id. */
async function startServer(ownerId: string | number): Promise<string> {
  const response = {
    action: ScriptedAction.respond,
    status: 200,
    body: { owner: { id: ownerId } },
  };
  const handle = await scriptedServer.start([
    {
      method: 'GET',
      path: '/accounts/a1',
      // One response per check: the scripted server serves each response once, and two checks read the account.
      responses: [response, response],
    },
  ]);
  stopServers.push(() => handle.stop());
  return handle.origin;
}

/** Runs `stainlex monitor run --format json` with a request check and a call check, each asserting the schema. */
async function runDriftCheck(scenario: string, origin: string): Promise<IDriftRun> {
  const root = join(scratchDirectory, scenario);
  const checks = join(root, 'monitors');
  mkdirSync(checks, { recursive: true });
  copyFileSync(join(fixtureRoot, 'openapi.yml'), join(root, 'openapi.yml'));
  writeFileSync(
    join(root, 'stainlex.yml'),
    readFileSync(join(fixtureRoot, 'stainlex.yml'), 'utf8').replace('__ORIGIN__', origin),
  );
  for (const [name, step] of Object.entries(stepLines)) {
    writeFileSync(
      join(checks, `${name}.monitor.yml`),
      [
        `name: ${name}`,
        'environment: production',
        'steps:',
        ...step,
        '    assert:',
        '      - matchesSchema: true',
        '',
      ].join('\n'),
    );
  }
  const outcome = await runCli(root, [
    '--format',
    'json',
    '--config',
    join(root, 'stainlex.yml'),
    '--spec',
    join(root, 'openapi.yml'),
    'monitor',
    'run',
    '--dir',
    checks,
    '--state',
    join(root, 'state.json'),
    '--no-notify',
    '--no-report-file',
  ]);
  return { exitCode: outcome.exitCode, report: JSON.parse(outcome.stdout) as IDriftReport };
}

describe('f48-acceptance-5: schema drift (task 985)', () => {
  it(
    'fails both the request and the call check naming /owner/id when owner.id is a number where the spec says string',
    async () => {
      const { exitCode, report } = await runDriftCheck('drift', await startServer(42));
      expect(exitCode).toBe(1);
      expect(report.isFailing).toBe(true);
      expect(report.checks.map((check) => [check.name, check.status])).toEqual([
        ['raw-request', 'failed'],
        ['sdk-call', 'failed'],
      ]);
      for (const check of report.checks) {
        expect(check.steps.flatMap((step) => step.assertions)).toEqual([
          {
            description: 'matchesSchema',
            status: 'failed',
            expected: 'matchesSchema',
            actual: 'at /owner/id: expected string, got 42',
          },
        ]);
      }
    },
    testTimeoutMs,
  );

  it(
    'passes the control run where owner.id is a string',
    async () => {
      const { exitCode, report } = await runDriftCheck('control', await startServer('abc'));
      expect(exitCode).toBe(0);
      expect(report.isFailing).toBe(false);
      expect(report.checks.map((check) => check.status)).toEqual(['passed', 'passed']);
    },
    testTimeoutMs,
  );
});
