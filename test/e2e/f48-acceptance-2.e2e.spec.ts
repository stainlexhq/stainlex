import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';

import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedRoute,
  type IScriptedServerHandle,
} from '../../packages/conformance/src/index.js';
import type { ISlackWebhookBody } from '../../packages/monitor/src/index.js';
import { repositoryRoot, runCli, testTimeoutMs } from './e2e-support.js';

/**
 * F48 acceptance 2 (task 981), the part a machine can walk: the migration guide, followed from an export to the first
 * Slack message. The commands, the Slack route and the minutes a reader needs come from the guide's own text, so a
 * step added to the guide, or a command that stops working, turns this red. A local server stands in for the
 * customer's API and another for Slack. A person with a stopwatch is the other part, and is not proved here.
 */

/** The part of an exported Runscope test this spec reads. */
interface IExportedTest {
  name: string;
}

const guide = readFileSync(
  join(repositoryRoot, 'wiki/04-migration/runscope-migration-guide.md'),
  'utf8',
);
const bucketDirectory = join(repositoryRoot, 'test/fixtures/runscope/checkout-bucket');
const limitMs = 10 * 60_000;
/** The step of the guide whose last command sends the first Slack message. */
const firstMessageStep = 5;
/** The runs the walk makes of the bucket's checks: each needs the API's answers afresh. */
const runsOfTheApi = 2;
/**
 * The test of the bucket that is not exported: it reads a cart that only another test makes, so it cannot pass alone,
 * in Runscope either, and mending it is no part of the migration.
 */
const testLeftBehind = 'order-history';
const workspace = mkdtempSync(join(tmpdir(), 'stainlex-f48-acceptance-2-'));
const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);
let api: IScriptedServerHandle;
let slack: IScriptedServerHandle;

/** @returns one numbered step of the guide, its heading included. */
function readStep(step: number): string {
  return guide.split(/^(?=## )/mu).find((section) => section.startsWith(`## ${step}. `)) ?? '';
}

/** @returns the `stainlex` commands of a step's `sh` blocks, as arguments, with the shell's `*.json` expanded. */
function listCommands(step: number): string[][] {
  return readStep(step)
    .split('\n')
    .filter((line) => line.startsWith('stainlex '))
    .map((line) => line.split(/\s+/u).slice(1).flatMap(expandGlob));
}

/** @returns the files a shell puts in place of `export/*.json`; any other argument as it is. */
function expandGlob(argument: string): string[] {
  return argument === 'export/*.json'
    ? readdirSync(join(workspace, 'export'))
        .sort()
        .map((file) => `export/${file}`)
    : [argument];
}

/** @returns the minutes the guide's headings give its steps up to and including one. */
function sumGuideMinutes(lastStep: number): number {
  return Array.from({ length: lastStep }, (_, index) => {
    const minutes = /\((?:about )?(\d+) minutes?\)/u.exec(readStep(index + 1))?.[1];
    expect(minutes, `step ${index + 1} of the guide states its minutes`).toBeDefined();
    return Number(minutes);
  }).reduce((sum, minutes) => sum + minutes, 0);
}

/** Adds top-level keys to an imported check, as a user edits the file. */
function appendToCheck(name: string, text: string): void {
  appendFileSync(join(workspace, 'monitors', `${name}.monitor.yml`), `${text}\n`);
}

beforeAll(async () => {
  const routes = JSON.parse(
    readFileSync(join(bucketDirectory, 'scripted-server.json'), 'utf8'),
  ) as IScriptedRoute[];
  api = await scriptedServer.start(
    routes.map((route) => ({
      ...route,
      responses: Array.from({ length: runsOfTheApi }, () => route.responses).flat(),
    })),
  );
  slack = await scriptedServer.start([
    {
      method: 'POST',
      path: '/hook',
      responses: [{ action: ScriptedAction.respond, status: 200, body: 'ok' }],
    },
  ]);
  // Step 1, by hand in Runscope's screens: the exports of the bucket, in one folder.
  mkdirSync(join(workspace, 'export'));
  const tests = JSON.parse(
    readFileSync(join(bucketDirectory, 'tests.json'), 'utf8'),
  ) as IExportedTest[];
  for (const test of tests.filter(({ name }) => name !== testLeftBehind)) {
    writeFileSync(join(workspace, 'export', `${test.name}.json`), JSON.stringify(test));
  }
  for (const file of readdirSync(join(bucketDirectory, 'environments'))) {
    const text = readFileSync(join(bucketDirectory, 'environments', file), 'utf8');
    writeFileSync(
      join(workspace, 'export', file),
      text.replaceAll('https://checkout.monitor.invalid', api.origin),
    );
  }
});

afterAll(async () => {
  await Promise.all([api.stop(), slack.stop()]);
  rmSync(workspace, { recursive: true, force: true });
});

describe('f48-acceptance-2', () => {
  it(
    'the migration guide leads from an export to the first Slack message in under 10 minutes',
    async ({ annotate }) => {
      const startedMs = performance.now();

      const [dryRun = [], importing = []] = listCommands(2);
      const dry = await runCli(workspace, dryRun);
      expect({ exitCode: dry.exitCode, stderr: dry.stderr }).toEqual({ exitCode: 0, stderr: '' });
      expect(readdirSync(workspace)).toEqual(['export']);
      const imported = await runCli(workspace, importing);
      expect({ exitCode: imported.exitCode, stderr: imported.stderr }).toEqual({
        exitCode: 0,
        stderr: '',
      });

      // Steps 3 and 4: the report names every variable; no other knowledge of the bucket is used.
      const report = readFileSync(join(workspace, 'monitors/runscope-import-report.md'), 'utf8');
      const secrets = report.split('## Secrets moved to env')[1]?.split('\n## ')[0] ?? '';
      const names = [...secrets.matchAll(/^- `([A-Z0-9_]+)`/gmu)].map((match) => match[1] ?? '');
      expect(names.length).toBeGreaterThan(0);
      const environment: Record<string, string> = Object.fromEntries(
        names.map((name) => [name, `value-of-${name}`]),
      );

      const [localRun = [], slackRun = []] = listCommands(firstMessageStep);
      const local = await runCli(workspace, localRun, undefined, environment);
      expect(local.stdout).toContain(
        '3 of 3 checks passed, 0 failed, 0 skipped; Slack: 0 sent, 0 failed',
      );
      expect(local.exitCode).toBe(0);
      expect(slack.listRecordedRequests()).toEqual([]);

      const route = /^ {2}slack:\n {4}webhook: "\{\{env\.(\w+)\}\}"$/mu.exec(readStep(4));
      const routeText = (route?.[0] ?? '').replaceAll(/^ {2}/gmu, '');
      appendToCheck(slackRun.at(-1) ?? '', `notify: every-run\n${routeText}`);
      const posted = await runCli(workspace, slackRun, undefined, {
        ...environment,
        [route?.[1] ?? '']: `${slack.origin}/hook`,
      });
      const walkMs = performance.now() - startedMs;

      expect({ exitCode: posted.exitCode, stderr: posted.stderr }).toEqual({
        exitCode: 0,
        stderr: '',
      });
      const [message, ...others] = slack.listRecordedRequests();
      expect(others).toEqual([]);
      const card = (JSON.parse(message?.body ?? '') as ISlackWebhookBody).attachments[0];
      expect(JSON.stringify(card)).toContain('catalogue');
      expect(JSON.stringify(card)).toContain('Passed');

      const guideMs = sumGuideMinutes(firstMessageStep) * 60_000;
      await annotate(
        `f48-acceptance-2: the commands took ${(walkMs / 1000).toFixed(1)} s, the guide gives its reader ${guideMs / 60_000} min`,
      );
      // The guide's minutes are for a step as a whole, its commands included, so the two are not added up.
      expect(guideMs).toBeLessThan(limitMs);
      expect(walkMs).toBeLessThan(guideMs);
    },
    testTimeoutMs,
  );
});
