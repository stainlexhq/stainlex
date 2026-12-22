import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { MonitorRunnerTarget } from '../enums/monitor-runner-target.enum.js';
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

/** Runs `init --target cloudflare-workers` over a one-check directory and returns the two written files. */
const writeFiles = (): { wrangler: string; schema: string } => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-cloudflare-template-'));
  new MonitorInitService(
    buildCheckFileLoader(),
    new ScheduleService(),
    new CheckFileWriterService(root),
    '1.2.3',
  ).init({
    ci: MonitorRunnerTarget.cloudflareWorkers,
    checkDirectory: writeMonitorDirectory({ 'a.monitor.yml': check }),
    outputPath: null,
  });
  return {
    wrangler: readFileSync(join(root, 'wrangler.toml'), 'utf8'),
    schema: readFileSync(join(root, 'monitor-d1-schema.sql'), 'utf8'),
  };
};

describe('the Cloudflare Workers files', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('fills the version slot and leaves no slot behind', () => {
    const { wrangler, schema } = writeFiles();
    expect(wrangler).toContain('1.2.3');
    for (const text of [wrangler, schema]) {
      expect(text).not.toContain('__STAINLEX_VERSION__');
      expect(text).not.toContain('__ENVIRONMENT_');
    }
  });

  it('fires every minute', () => {
    const { wrangler } = writeFiles();
    expect(wrangler).toMatch(/^\[triggers\]\ncrons = \["\* \* \* \* \*"\]$/mu);
    expect(wrangler).toMatch(/^main = "index\.mjs"$/mu);
    expect(wrangler).toMatch(/^\[limits\]\ncpu_ms = 30000$/mu);
    expect(wrangler).not.toMatch(/^[^#\n]*nodejs_compat/mu);
  });

  it('lists one secret put per env name, sorted', () => {
    const { wrangler } = writeFiles();
    const secretLines = wrangler.split('\n').filter((line) => line.includes('wrangler secret put'));
    expect(secretLines).toEqual([
      '#   wrangler secret put ALPHA_KEY',
      '#   wrangler secret put CARDS_TOKEN',
      '#   wrangler secret put ZED_KEY',
    ]);
  });

  it('binds D1 and R2 by the names the one copy holds, and leaves STAINLEX_MONITOR_ENVIRONMENT commented', () => {
    const { wrangler } = writeFiles();
    for (const name of [
      'STAINLEX_MONITOR_DB',
      'STAINLEX_MONITOR_REPORT_BUCKET',
      'STAINLEX_MONITOR_ENVIRONMENT',
    ]) {
      expect(runnerEnvironmentConstant).toContain(`'${name}'`);
      expect(wrangler).toContain(name);
    }
    expect(wrangler).toMatch(/^binding = "STAINLEX_MONITOR_DB"$/mu);
    expect(wrangler).toMatch(/^binding = "STAINLEX_MONITOR_REPORT_BUCKET"$/mu);
    expect(wrangler).toMatch(/^\[vars\]$/mu);
    expect(wrangler).toMatch(/^# STAINLEX_MONITOR_ENVIRONMENT = /mu);
    expect(wrangler).not.toMatch(/^STAINLEX_MONITOR_ENVIRONMENT/mu);
  });

  it('offers the run history, in R2 or D1, commented out (F48 M17, task 1213)', () => {
    const { wrangler } = writeFiles();
    expect(runnerEnvironmentConstant).toContain("'STAINLEX_MONITOR_HISTORY_BUCKET'");
    expect(wrangler).toMatch(/^# binding = "STAINLEX_MONITOR_HISTORY_BUCKET"$/mu);
    expect(wrangler).not.toMatch(/^binding = "STAINLEX_MONITOR_HISTORY_BUCKET"$/mu);
    expect(wrangler).toContain('wrangler r2 bucket create stainlex-monitor-history');
    expect(wrangler).toMatch(/^# STAINLEX_MONITOR_HISTORY = "d1:\/\/STAINLEX_MONITOR_DB"/mu);
    expect(wrangler).not.toMatch(/^STAINLEX_MONITOR_HISTORY/mu);
  });

  it('offers the dashboard prefix commented out, as an R2 path', () => {
    const { wrangler } = writeFiles();
    expect(wrangler).toMatch(
      /^# STAINLEX_MONITOR_DASHBOARD = "r2:\/\/stainlex-monitor-reports\/dashboard"/mu,
    );
    expect(wrangler).not.toMatch(/^STAINLEX_MONITOR_DASHBOARD/mu);
  });

  it('names the reports bucket in [vars] as the bucket it binds, for the Slack card', () => {
    const { wrangler } = writeFiles();
    expect(runnerEnvironmentConstant).toContain("'STAINLEX_MONITOR_REPORT_BUCKET_NAME'");
    const bucketName = /^bucket_name = "([^"]+)"$/mu.exec(wrangler)?.[1];
    expect(bucketName).toBe('stainlex-monitor-reports');
    expect(wrangler).toMatch(
      new RegExp(
        `^\\[vars\\]\\n(?:#.*\\n)*STAINLEX_MONITOR_REPORT_BUCKET_NAME = "${bucketName ?? ''}"`,
        'mu',
      ),
    );
  });

  it('marks every unconfirmed field with its G row', () => {
    const { wrangler, schema } = writeFiles();
    expect(wrangler).toMatch(/G13: the `compatibility_date`.*\n.*spellings/u);
    expect(wrangler).toMatch(/G8: that the D1 schema's upsert/u);
    expect(wrangler).toMatch(/UNCONFIRMED: the command spellings, raw 12 G13/u);
    expect(schema).toMatch(/UNCONFIRMED \(raw 12 G8\)/u);
  });

  it('comments the database id placeholder where it stands', () => {
    const { wrangler } = writeFiles();
    expect(wrangler).toMatch(/^database_id = "REPLACE-[^"]*" # replace /mu);
  });

  it('keeps every SQL comment free of a semicolon, so a statement splitter cannot cut inside one', () => {
    const { schema } = writeFiles();
    const commentLines = schema.split('\n').filter((line) => line.startsWith('--'));
    expect(commentLines.length).toBeGreaterThan(0);
    expect(commentLines.filter((line) => line.includes(';'))).toEqual([]);
  });

  it('writes no secret value, no CR and no replacement character', () => {
    vi.stubEnv('ZED_KEY', sentinelSecret);
    const { wrangler, schema } = writeFiles();
    for (const text of [wrangler, schema]) {
      expect(text).not.toContain(sentinelSecret);
      expect(text).not.toContain('\r');
      expect(text).not.toContain(String.fromCodePoint(0xfffd));
    }
  });

  it('writes the same bytes on two runs', () => {
    expect(writeFiles()).toEqual(writeFiles());
  });
});
