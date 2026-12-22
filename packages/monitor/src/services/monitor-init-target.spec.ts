import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { MonitorRunnerTarget } from '../enums/monitor-runner-target.enum.js';
import type { IMonitorWriteOutcome } from '../interfaces/i-monitor-write-outcome.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckFileWriterService } from './check-file-writer.service.js';
import { MonitorInitService } from './monitor-init.service.js';
import { ScheduleService } from './schedule.service.js';

const check = `name: a
schedule: { every: 10m }
steps:
  - request:
      method: GET
      path: /owners
      headers:
        x-0: '{{env.ZED_KEY}}'
`;

/** The files each serverless target writes by default, relative to the output directory. */
const serverlessFiles: Readonly<Record<string, readonly string[]>> = {
  [MonitorRunnerTarget.awsLambda]: ['template.yaml'],
  [MonitorRunnerTarget.cloudflareWorkers]: ['wrangler.toml', 'monitor-d1-schema.sql'],
  [MonitorRunnerTarget.gcpCloudRun]: [
    'service.yaml',
    'deploy-cloud-run.sh',
    'Dockerfile.cloud-run',
  ],
};

/** A `config.yml` whose every secret slot (M17 appendix §B: channels and heartbeat) is an `{{env.NAME}}` reference. */
const secretSettings = `channels:
  team-slack: { slack: { webhook: "{{env.SLACK_WEBHOOK}}" }, default: true }
  oncall: { pagerduty: { routingKey: "{{env.PD_ROUTING_KEY}}" } }
  api-team-mail: { email: { smtp: "{{env.SMTP_URL}}", from: monitor@example.com, to: [api-team@example.com] } }
  incident-hook: { webhook: { url: "{{env.HOOK_URL}}", secret: "{{env.HOOK_SECRET}}" } }
heartbeat: { url: "{{env.HEARTBEAT_URL}}", failUrl: "{{env.HEARTBEAT_FAIL_URL}}" }
`;

/** The variables `secretSettings` names, each set to a sentinel by the secret sweep. */
const secretSettingsNames = [
  'SLACK_WEBHOOK',
  'PD_ROUTING_KEY',
  'SMTP_URL',
  'HOOK_URL',
  'HOOK_SECRET',
  'HEARTBEAT_URL',
  'HEARTBEAT_FAIL_URL',
];

/** Runs `init` for a target in a repository root, over a monitors directory with one check and extra files. */
const run = (
  target: MonitorRunnerTarget,
  root: string,
  outputPath: string | null = null,
  files: Readonly<Record<string, string>> = {},
): IMonitorWriteOutcome =>
  new MonitorInitService(
    buildCheckFileLoader(),
    new ScheduleService(),
    new CheckFileWriterService(root),
    '1.2.3',
  ).init({
    ci: target,
    checkDirectory: writeMonitorDirectory({ 'a.monitor.yml': check, ...files }),
    outputPath,
  });

const newRoot = (): string => mkdtempSync(join(tmpdir(), 'stainlex-init-target-'));

describe('monitor init for the serverless targets', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(Object.entries(serverlessFiles))('writes every file of %s', (target, files) => {
    const root = newRoot();
    const outcome = run(target as MonitorRunnerTarget, root);
    expect(outcome.isFailing).toBe(false);
    expect(outcome.writtenPaths).toEqual(files);
    for (const file of files) {
      expect(existsSync(join(root, file))).toBe(true);
    }
  });

  it('writes the files under --output as a directory', () => {
    const root = newRoot();
    const outcome = run(MonitorRunnerTarget.cloudflareWorkers, root, 'deploy/cf');
    expect(outcome.writtenPaths).toEqual([
      'deploy/cf/wrangler.toml',
      'deploy/cf/monitor-d1-schema.sql',
    ]);
  });

  it("refuses to overwrite any of a target's files", () => {
    const root = newRoot();
    const existing = join(root, 'monitor-d1-schema.sql');
    mkdirSync(dirname(existing), { recursive: true });
    writeFileSync(existing, 'mine');
    const outcome = run(MonitorRunnerTarget.cloudflareWorkers, root);
    expect(outcome.isFailing).toBe(true);
    expect(outcome.writtenPaths).toEqual([]);
    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Monitor/InitTargetExists',
    ]);
    expect(outcome.diagnostics[0]?.message).toContain('monitor-d1-schema.sql');
    expect(existsSync(join(root, 'wrangler.toml'))).toBe(false);
    expect(readFileSync(existing, 'utf8')).toBe('mine');
  });

  it('names a path that contains " already exists" whole', () => {
    const root = newRoot();
    const output = 'a already exists b';
    mkdirSync(join(root, output), { recursive: true });
    writeFileSync(join(root, output, 'wrangler.toml'), 'mine');
    const outcome = run(MonitorRunnerTarget.cloudflareWorkers, root, output);
    expect(outcome.diagnostics.map((diagnostic) => diagnostic.message)).toEqual([
      expect.stringContaining(`${output}/wrangler.toml already exists and was not overwritten.`),
    ]);
    expect(existsSync(join(root, output, 'monitor-d1-schema.sql'))).toBe(false);
  });

  it('refuses two environment names that share one CloudFormation parameter id, and writes nothing', () => {
    const root = newRoot();
    const clashing = check.replace(
      "x-0: '{{env.ZED_KEY}}'",
      "x-0: '{{env.A_B}}'\n        x-1: '{{env.AB}}'",
    );
    const outcome = new MonitorInitService(
      buildCheckFileLoader(),
      new ScheduleService(),
      new CheckFileWriterService(root),
      '1.2.3',
    ).init({
      ci: MonitorRunnerTarget.awsLambda,
      checkDirectory: writeMonitorDirectory({ 'a.monitor.yml': clashing }),
      outputPath: null,
    });
    expect(outcome.isFailing).toBe(true);
    expect(outcome.writtenPaths).toEqual([]);
    expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Monitor/InitParameterIdCollision',
    ]);
    expect(outcome.diagnostics[0]?.message).toContain('AB, A_B');
    expect(existsSync(join(root, 'template.yaml'))).toBe(false);
  });

  it.each(['ScheduleState', '__'])(
    'refuses the environment name %s, whose CloudFormation parameter id is empty or taken',
    (name) => {
      const root = newRoot();
      const outcome = new MonitorInitService(
        buildCheckFileLoader(),
        new ScheduleService(),
        new CheckFileWriterService(root),
        '1.2.3',
      ).init({
        ci: MonitorRunnerTarget.awsLambda,
        checkDirectory: writeMonitorDirectory({
          'a.monitor.yml': check.replace('ZED_KEY', name),
        }),
        outputPath: null,
      });
      expect(outcome.isFailing).toBe(true);
      expect(outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
        'Monitor/InitParameterIdCollision',
      ]);
      expect(existsSync(join(root, 'template.yaml'))).toBe(false);
    },
  );

  it('writes the same bytes twice', () => {
    for (const [target, files] of Object.entries(serverlessFiles)) {
      const first = newRoot();
      const second = newRoot();
      run(target as MonitorRunnerTarget, first);
      run(target as MonitorRunnerTarget, second);
      for (const file of files) {
        expect(readFileSync(join(first, file))).toEqual(readFileSync(join(second, file)));
      }
    }
  });

  it('writes no secret value into any deploy file', () => {
    vi.stubEnv('ZED_KEY', 'sekret-value-123');
    for (const [target, files] of Object.entries(serverlessFiles)) {
      const root = newRoot();
      run(target as MonitorRunnerTarget, root);
      for (const file of files) {
        const text = readFileSync(join(root, file), 'utf8');
        expect(text).not.toContain('sekret-value-123');
        expect(text).not.toContain('\r');
        expect(text).not.toContain(String.fromCodePoint(0xfffd));
      }
    }
  });

  it('writes no config.yml secret into the deploy files of any target (M17 sentinel sweep)', async () => {
    const sentinels = new SecretSentinelScanner(secretSettingsNames.length);
    secretSettingsNames.forEach((name, index) => vi.stubEnv(name, sentinels.values[index]));
    for (const target of Object.values(MonitorRunnerTarget)) {
      const root = newRoot();
      const outcome = run(target, root, null, { 'config.yml': secretSettings });
      expect(outcome.isFailing).toBe(false);
      expect(outcome.writtenPaths.length).toBeGreaterThan(0);
      const paths = outcome.writtenPaths.map((file) => join(root, file));
      expect(await sentinels.scanFiles(paths)).toEqual([]);
    }
  });
});
