import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createStainlexCore } from '@stainlex/core';
import {
  AjvCompilingValidatorSource,
  MonitorCheckStatus,
  MonitorRunnerTarget,
  parseMonitorStateText,
  type IMonitorWriteOutcome,
  type IRunOnceSummary,
  type ISlackWebhookBody,
} from '@stainlex/monitor';
import { runnerEnvironmentVariables } from '@stainlex/monitor-runners';
import {
  createScriptedServer,
  ScriptedAction,
  SecretSentinelScanner,
  type IScriptedServerHandle,
} from '@stainlex/monitor/test-support';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { ILambdaAcceptanceS3 } from '../interfaces/i-lambda-acceptance-bundle.js';
import {
  buildLambdaAcceptanceBundle,
  buildScratchRuntimes,
  importBundledHandler,
  startS3Endpoint,
  stubS3Environment,
} from './aws-lambda-acceptance.spec-support.js';

/** The check fixture: one check on a 1-minute schedule, with an environments file of two named environments. */
const statusChecks = fileURLToPath(
  new URL('../../../../test/fixtures/monitor-runners/aws-lambda/status/', import.meta.url),
);

const bucket = 'acceptance-bucket';
const firstRunAt = new Date('2026-12-12T10:00:00.000Z');
const aMinuteMs = 60_000;
const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-m16-aws-acceptance-'));
const stops: Array<() => Promise<void>> = [];
const sentinels = new SecretSentinelScanner(2);

let runtimeDirectory = '';

/** Starts a scripted `/ok` target whose answers are `statuses`, in order. */
async function startTarget(statuses: readonly number[]): Promise<IScriptedServerHandle> {
  const handle = await createScriptedServer().start([
    {
      method: 'GET',
      path: '/ok',
      responses: statuses.map((status) => ({ action: ScriptedAction.respond, status, body: {} })),
    },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** Starts a scripted Slack that accepts `count` posts to `/hook`. */
async function startSlack(count: number): Promise<IScriptedServerHandle> {
  const handle = await createScriptedServer().start([
    {
      method: 'POST',
      path: '/hook',
      responses: Array.from({ length: count }, () => ({
        action: ScriptedAction.respond,
        status: 200,
        rawBody: 'ok',
      })),
    },
  ]);
  stops.push(() => handle.stop());
  return handle;
}

/** Starts the local S3 the bundled handler's `S3Client` talks to. */
async function startS3(): Promise<ILambdaAcceptanceS3> {
  const s3 = await startS3Endpoint();
  stops.push(() => s3.stop());
  return s3;
}

/**
 * Writes `template.yaml` with `monitor init --target aws-lambda` under `<directory>/deploy`.
 *
 * @remarks
 * `monitor init` roots its writer at the working directory and refuses an absolute or outside `--output`, so the
 * working directory is the scratch directory for the call. This holds because the `unit` project runs each file in its
 * own forks-pool process and a file's tests run one after another; it would not under worker threads or `concurrent`.
 *
 * @param directory - the scratch directory.
 * @returns what `init` answered.
 */
function writeDeployTemplate(directory: string): IMonitorWriteOutcome {
  const workingDirectory = process.cwd();
  process.chdir(directory);
  try {
    return createStainlexCore({
      clock: { now: () => new Date() },
      random: { nextFloat: () => Math.random() },
    }).monitor.init({
      ci: MonitorRunnerTarget.awsLambda,
      checkDirectory: statusChecks,
      outputPath: 'deploy',
    });
  } finally {
    process.chdir(workingDirectory);
  }
}

/** Reads the Slack bodies a scripted Slack recorded, in order. */
function readSlackBodies(slack: IScriptedServerHandle): ISlackWebhookBody[] {
  return slack
    .listRecordedRequests()
    .map(({ body }): ISlackWebhookBody => JSON.parse(body) as ISlackWebhookBody);
}

/** Lists the text of every file under a directory. */
function readTreeTexts(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'));
}

beforeAll(async () => {
  runtimeDirectory = await buildScratchRuntimes(scratchRoot);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

afterAll(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
  rmSync(scratchRoot, { recursive: true, force: true });
});

describe('the AWS Lambda runner, end to end (F48, M16 task 1023)', () => {
  it('m16-aws-acceptance-1', async () => {
    const primary = await startTarget([200]);
    const secondary = await startTarget([500, 200]);
    const slack = await startSlack(2);
    const s3 = await startS3();
    const bundle = await buildLambdaAcceptanceBundle({
      scratchRoot,
      runtimeDirectory,
      fixtureDirectory: statusChecks,
      origins: { PRIMARY_ORIGIN: primary.origin, SECONDARY_ORIGIN: secondary.origin },
      name: 'status-bundle-1',
      deno: null,
    });
    stubS3Environment(s3.origin, bucket, {
      SLACK_HOOK: `${slack.origin}/hook`,
      API_TOKEN: sentinels.values[0] ?? '',
      [runnerEnvironmentVariables.environment]: 'secondary',
    });
    const handler = await importBundledHandler(bundle.directory);
    vi.useFakeTimers({ toFake: ['Date'] });

    vi.setSystemTime(firstRunAt);
    const failing = await handler();
    vi.setSystemTime(new Date(firstRunAt.getTime() + aMinuteMs));
    const passing = await handler();

    expect(failing).toEqual({
      checks: 1,
      failed: 1,
      messagesSent: 1,
      deliveriesFailed: 0,
      isLeaseHeld: false,
    });
    expect(passing).toEqual({
      checks: 1,
      failed: 0,
      messagesSent: 1,
      deliveriesFailed: 0,
      isLeaseHeld: false,
    });
    expect(secondary.listRecordedRequests()).toHaveLength(2);
    expect(primary.listRecordedRequests()).toHaveLength(0);
    const [failureCard, recoveredCard] = readSlackBodies(slack);
    expect(failureCard?.attachments).toHaveLength(1);
    expect(failureCard?.attachments[0]?.title).toContain('status');
    expect(recoveredCard?.attachments).toHaveLength(1);
    expect(recoveredCard?.attachments[0]?.title).toContain('status');
    expect(recoveredCard?.attachments[0]?.text).not.toBe(failureCard?.attachments[0]?.text);
    expect([...s3.objects.keys()].sort()).toEqual([
      `${bucket}/monitor-state.json`,
      `${bucket}/reports/2026-12-12T10-00-00.000Z.html`,
      `${bucket}/reports/2026-12-12T10-01-00.000Z.html`,
    ]);
    const stored = parseMonitorStateText(
      s3.objects.get(`${bucket}/monitor-state.json`) ?? '',
      new AjvCompilingValidatorSource().state(),
    );
    expect(stored.problem).toBeNull();
    expect(stored.state.checks).toEqual([
      expect.objectContaining({
        name: 'status',
        lastStatus: MonitorCheckStatus.passed,
        lastRunAt: '2026-12-12T10:01:00.000Z',
        consecutiveFailures: 0,
        failingSince: null,
      }),
    ]);
  });

  it('m16-aws-acceptance-3', async () => {
    const primary = await startTarget([500]);
    const slack = await startSlack(1);
    const s3 = await startS3();
    const webhook = `${slack.origin}/hook`;
    const bundle = await buildLambdaAcceptanceBundle({
      scratchRoot,
      runtimeDirectory,
      fixtureDirectory: statusChecks,
      origins: { PRIMARY_ORIGIN: primary.origin, SECONDARY_ORIGIN: primary.origin },
      name: 'status-bundle-3',
      deno: null,
    });
    stubS3Environment(s3.origin, bucket, {
      SLACK_HOOK: webhook,
      API_TOKEN: sentinels.values[0] ?? '',
    });
    const handler: () => Promise<IRunOnceSummary> = await importBundledHandler(bundle.directory);
    const template = join(scratchRoot, 'deploy');
    const init = writeDeployTemplate(scratchRoot);

    const summary = await handler();

    expect(init.diagnostics).toEqual([]);
    expect(summary.failed).toBe(1);
    expect(primary.listRecordedRequests()).toHaveLength(1);
    expect(JSON.stringify(primary.listRecordedRequests()[0]?.headers)).toContain(
      sentinels.values[0] ?? '',
    );
    expect(slack.listRecordedRequests()).toHaveLength(1);
    const files = [...readTreeTexts(bundle.directory), ...readTreeTexts(template)];
    const stored = [...s3.objects.values()];
    const slackTexts = slack.listRecordedRequests().map(({ body }) => body);
    expect(files.length).toBeGreaterThan(0);
    expect(stored).toHaveLength(2);
    expect(sentinels.scanTexts([...files, ...stored, ...slackTexts])).toEqual([]);
    expect([...files, ...stored].filter((text) => text.includes(webhook))).toEqual([]);
  });
});
