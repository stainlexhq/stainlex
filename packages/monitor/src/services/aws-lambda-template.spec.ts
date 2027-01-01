import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse, parseDocument } from 'yaml';

import { serverlessHostTimeLimitMs } from '../constants/run-deadline.constant.js';
import { MonitorRunnerTarget } from '../enums/monitor-runner-target.enum.js';
import type { IAwsLambdaTemplate } from '../interfaces/i-aws-lambda-template.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckFileWriterService } from './check-file-writer.service.js';
import { MonitorInitService } from './monitor-init.service.js';
import { ScheduleService } from './schedule.service.js';

const sentinelSecret = 'sekret-value-123';

const check = `name: a
schedule: { every: 10m }
steps:
  - request:
      method: GET
      path: /owners
      headers:
        x-0: '{{env.ZED_KEY}}'
        x-1: '{{env.ALPHA_KEY}}'
        x-2: '{{env.CARDS_TOKEN}}'
`;

/** The one copy of the variable names, which the deploy templates must repeat as text. */
const runnerEnvironmentConstant = readFileSync(
  fileURLToPath(
    new URL(
      '../../../monitor-runners/src/constants/runner-environment.constant.ts',
      import.meta.url,
    ),
  ),
  'utf8',
);

/** A `config.yml` whose PagerDuty routing key is an `{{env.NAME}}` reference. */
const settings = `channels:
  pager:
    pagerduty: { routingKey: '{{env.PD_ROUTING_KEY}}' }
`;

/** Runs `init --target aws-lambda` over a one-check directory and returns the written `template.yaml` text. */
const writeTemplate = (files: Readonly<Record<string, string>> = {}): string => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-aws-template-'));
  new MonitorInitService(
    buildCheckFileLoader(),
    new ScheduleService(),
    new CheckFileWriterService(root),
    '1.2.3',
  ).init({
    ci: MonitorRunnerTarget.awsLambda,
    checkDirectory: writeMonitorDirectory({ 'a.monitor.yml': check, ...files }),
    outputPath: null,
  });
  return readFileSync(join(root, 'template.yaml'), 'utf8');
};

/** Parses the written template as YAML and fails on any syntax error. */
const parseTemplate = (text: string): IAwsLambdaTemplate => {
  expect(parseDocument(text).errors).toEqual([]);
  return parse(text) as IAwsLambdaTemplate;
};

describe('the AWS SAM template', () => {
  it('gives a run the time the deadline counts on (F50 task 1704)', () => {
    const template = readFileSync(
      fileURLToPath(new URL('../../templates/aws-lambda-template.yaml', import.meta.url)),
      'utf8',
    );
    expect(template).toContain(`Timeout: ${serverlessHostTimeLimitMs / 1000}
`);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is valid YAML and fills the version slot', () => {
    const text = writeTemplate();
    expect(() => parseTemplate(text)).not.toThrow();
    expect(text).toContain('1.2.3');
    expect(text).not.toContain('__STAINLEX_VERSION__');
    expect(text).not.toContain('__ENVIRONMENT_NAME');
  });

  it('declares a NoEcho parameter per env name, sorted', () => {
    const template = parseTemplate(writeTemplate());
    const parameters = Object.entries(template.Parameters);
    expect(parameters.map(([name]) => name).filter((name) => name !== 'ScheduleState')).toEqual([
      'ALPHAKEY',
      'CARDSTOKEN',
      'ZEDKEY',
    ]);
    for (const [name, parameter] of parameters) {
      if (name !== 'ScheduleState') {
        expect(parameter).toMatchObject({ Type: 'String', NoEcho: true });
      }
    }
    expect(template.Resources.MonitorFunction.Properties.Environment.Variables).toMatchObject({
      ALPHA_KEY: { Ref: 'ALPHAKEY' },
      CARDS_TOKEN: { Ref: 'CARDSTOKEN' },
      ZED_KEY: { Ref: 'ZEDKEY' },
    });
  });

  it('lists the routing key as a secret slot in template.yaml', () => {
    const template = parseTemplate(writeTemplate({ 'config.yml': settings }));

    expect(template.Parameters.PDROUTINGKEY).toMatchObject({ Type: 'String', NoEcho: true });
    expect(template.Resources.MonitorFunction.Properties.Environment.Variables).toMatchObject({
      PD_ROUTING_KEY: { Ref: 'PDROUTINGKEY' },
    });
  });

  it('gives every parameter a CloudFormation-safe id', () => {
    const template = parseTemplate(writeTemplate());
    for (const id of Object.keys(template.Parameters)) {
      expect(id).toMatch(/^[A-Za-z0-9]+$/u);
    }
  });

  it('writes no secret value', () => {
    vi.stubEnv('ZED_KEY', sentinelSecret);
    const text = writeTemplate();
    expect(text).not.toContain(sentinelSecret);
    expect(text).not.toContain('\r');
    expect(text).not.toContain(String.fromCodePoint(0xfffd));
  });

  it('sets reserved concurrency 1 and a one-minute rate', () => {
    const template = parseTemplate(writeTemplate());
    expect(template.Resources.MonitorFunction.Properties.ReservedConcurrentExecutions).toBe(1);
    expect(template.Resources.MonitorSchedule.Properties).toMatchObject({
      ScheduleExpression: 'rate(1 minute)',
      FlexibleTimeWindow: { Mode: 'OFF' },
      Target: { RetryPolicy: { MaximumRetryAttempts: 0 } },
    });
  });

  it('drops a throttled fire instead of queueing it', () => {
    const template = parseTemplate(writeTemplate());
    const config = template.Resources.MonitorFunction.Properties.EventInvokeConfig;
    expect(config.MaximumRetryAttempts).toBe(0);
    expect(config.MaximumEventAgeInSeconds).toBeLessThanOrEqual(60);
  });

  it('scopes the role to the one bucket', () => {
    const template = parseTemplate(writeTemplate());
    const statements = template.Resources.MonitorRole.Properties.Policies.flatMap(
      (policy) => policy.PolicyDocument.Statement,
    );
    expect(statements.flatMap((statement) => statement.Action).sort()).toEqual([
      's3:DeleteObject',
      's3:GetObject',
      's3:ListBucket',
      's3:PutObject',
    ]);
    const resources = statements.flatMap((statement) => statement.Resource);
    expect(resources).toEqual([
      { 'Fn::GetAtt': ['MonitorBucket', 'Arn'] },
      { 'Fn::Sub': `\${MonitorBucket.Arn}/*` },
    ]);
  });

  it('names the runner variables as the one copy does and leaves STAINLEX_MONITOR_ENVIRONMENT commented', () => {
    const text = writeTemplate();
    for (const name of [
      'STAINLEX_MONITOR_BUCKET',
      'STAINLEX_TOOLCHAIN_DENO',
      'STAINLEX_MONITOR_ENVIRONMENT',
    ]) {
      expect(runnerEnvironmentConstant).toContain(`'${name}'`);
      expect(text).toContain(name);
    }
    expect(text).toContain('# STAINLEX_MONITOR_ENVIRONMENT:');
    const variables =
      parseTemplate(text).Resources.MonitorFunction.Properties.Environment.Variables;
    expect(variables).not.toHaveProperty('STAINLEX_MONITOR_ENVIRONMENT');
    expect(variables).toHaveProperty('STAINLEX_MONITOR_BUCKET');
  });

  it('offers the run history commented out: the variable, and a statement for a bucket of its own (F48 M17, task 1213)', () => {
    const text = writeTemplate();
    expect(runnerEnvironmentConstant).toContain("'STAINLEX_MONITOR_HISTORY'");
    expect(text).toContain(
      `# STAINLEX_MONITOR_HISTORY:\n          #   Fn::Sub: s3://\${MonitorBucket}/`,
    );
    expect(text).toContain('REPLACE-WITH-THE-HISTORY-BUCKET/REPLACE-WITH-THE-PREFIX/*');
    expect(text).toContain('s3:prefix: REPLACE-WITH-THE-PREFIX/*');
    const template = parseTemplate(text);
    expect(template.Resources.MonitorFunction.Properties.Environment.Variables).not.toHaveProperty(
      'STAINLEX_MONITOR_HISTORY',
    );
    expect(JSON.stringify(template)).not.toContain('HISTORY');
    expect(text).toContain(
      '# STAINLEX_MONITOR_S3_ENDPOINT: https://REPLACE-WITH-THE-STORE-ENDPOINT',
    );
    expect(text).toContain(
      '# STAINLEX_MONITOR_S3_ACCESS_KEY_ID: REPLACE-WITH-THE-STORE-ACCESS-KEY-ID',
    );
    expect(JSON.stringify(template)).not.toContain('S3_ENDPOINT');
  });

  it('offers the dashboard prefix commented out beside the history', () => {
    const text = writeTemplate();
    expect(text).toContain(
      `# STAINLEX_MONITOR_DASHBOARD:\n          #   Fn::Sub: s3://\${MonitorBucket}/dashboard`,
    );
    expect(JSON.stringify(parseTemplate(text))).not.toContain('DASHBOARD');
  });

  it('tells the user to delete the layer block, and says what keeps two runs apart', () => {
    const text = writeTemplate();
    expect(text).toMatch(/delete.*layer/i);
    expect(text).toContain('two runs never go at once');
  });

  it('writes the same bytes on two runs', () => {
    expect(writeTemplate()).toBe(writeTemplate());
  });
});
