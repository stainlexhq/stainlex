import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { MonitorRunnerTarget } from '../enums/monitor-runner-target.enum.js';
import type { IMonitorWriteOutcome } from '../interfaces/i-monitor-write-outcome.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckFileWriterService } from './check-file-writer.service.js';
import { MonitorInitService } from './monitor-init.service.js';
import { ScheduleService } from './schedule.service.js';

/** A check with one request step whose header reads the given environment names. */
const check = (name: string, schedule: string, names: readonly string[]): string => `name: ${name}
schedule: ${schedule}
steps:
  - request:
      method: GET
      path: /owners
      headers:
${names.map((envName, index) => `        x-${index}: '{{env.${envName}}}'`).join('\n')}
`;

/** What one `init` run produced. */
interface IInitRun {
  root: string;
  outcome: IMonitorWriteOutcome;
}

/** Runs `init` in a new repository root over a monitors directory. */
const run = (
  files: Readonly<Record<string, string>>,
  ci = MonitorRunnerTarget.github,
  root = mkdtempSync(join(tmpdir(), 'stainlex-init-')),
): IInitRun => {
  const service = new MonitorInitService(
    buildCheckFileLoader(),
    new ScheduleService(),
    new CheckFileWriterService(root),
    '1.2.3',
  );
  const outcome = service.init({
    ci,
    checkDirectory: writeMonitorDirectory(files),
    outputPath: null,
  });
  return { root, outcome };
};

const githubPath = '.github/workflows/stainlex-monitor.yml';
const quiet = { 'a.monitor.yml': check('a', '{ every: 10m }', ['ZED_KEY', 'ALPHA_KEY']) };

/** Words that mean something only in stainlex's own wiki: its feature, milestone and research-row numbers, and its mark. */
const internalWords = /UNCONFIRMED|\braw \d+|§|\b[FM]\d{2}\b|\bG\d+\b/u;

describe('the monitor workflow templates', () => {
  it.each(Object.values(MonitorRunnerTarget))(
    'writes no word of our own wiki into the files for %s',
    (target) => {
      const { root, outcome } = run(quiet, target);
      expect(outcome.writtenPaths.length).toBeGreaterThan(0);
      for (const path of outcome.writtenPaths) {
        const lines = readFileSync(join(root, path), 'utf8').split('\n');
        expect(lines.filter((line) => internalWords.test(line))).toEqual([]);
      }
    },
  );

  it('writes an odd-minute cron off the hour', () => {
    const { root, outcome } = run(quiet);
    const text = readFileSync(join(root, githubPath), 'utf8');
    expect(outcome.writtenPaths).toEqual([githubPath]);
    expect(text).toContain("- cron: '3-59/5 * * * *'");
    expect(text).toContain('workflow_dispatch:');
    expect(text).toContain('concurrency:');
    expect(text).toContain('npx --yes @stainlex/cli@1.2.3 monitor run --due --runner-interval 5m');
  });

  it('sets up Deno in the workflow before running scripted checks', () => {
    const github = readFileSync(join(run(quiet).root, githubPath), 'utf8');
    const setup = 'run: npx --yes @stainlex/cli@1.2.3 monitor setup';
    expect(github).toContain(setup);
    expect(github.indexOf(setup)).toBeLessThan(github.indexOf('monitor run --due'));
    const gitlabRun = run(quiet, MonitorRunnerTarget.gitlab);
    const gitlab = readFileSync(
      join(gitlabRun.root, gitlabRun.outcome.writtenPaths[0] ?? ''),
      'utf8',
    );
    const gitlabSetup = '- npx --yes @stainlex/cli@1.2.3 monitor setup';
    expect(gitlab).toContain(gitlabSetup);
    expect(gitlab.indexOf(gitlabSetup)).toBeLessThan(gitlab.indexOf('monitor run --due'));
    for (const text of [github, gitlab]) {
      expect(text).not.toContain('seed:deno');
      expect(text).not.toContain('STAINLEX_DENO_DIR');
    }
  });

  it('caches the directory STAINLEX_CACHE_DIR names, in both templates', () => {
    const github = readFileSync(join(run(quiet).root, githubPath), 'utf8');
    expect(github).toContain('STAINLEX_CACHE_DIR: .stainlex/cache');
    expect(github.match(/^ {12}\.stainlex\/cache$/gm)).toHaveLength(2);
    expect(github).not.toContain('__');
    const gitlabRun = run(quiet, MonitorRunnerTarget.gitlab);
    const gitlab = readFileSync(
      join(gitlabRun.root, gitlabRun.outcome.writtenPaths[0] ?? ''),
      'utf8',
    );
    expect(gitlab).toContain('STAINLEX_CACHE_DIR: .stainlex/cache');
    // `.stainlex/` is cached whole, so the cache directory sits under a cached path.
    expect(gitlab).toContain(
      '    paths:\n      - .stainlex/monitor-state.json\n      - .stainlex/cache\n',
    );
  });

  it('names no task number in a template', () => {
    for (const ci of [MonitorRunnerTarget.github, MonitorRunnerTarget.gitlab]) {
      const { root, outcome } = run(quiet, ci);
      expect(readFileSync(join(root, outcome.writtenPaths[0] ?? ''), 'utf8')).not.toMatch(
        /\btasks? \d+/i,
      );
    }
  });

  it('maps every env name the checks use from secrets, sorted', () => {
    const { root } = run({
      ...quiet,
      'b.monitor.yml': check('b', '{ every: 10m }', ['MID_KEY', 'ALPHA_KEY']),
    });
    const text = readFileSync(join(root, githubPath), 'utf8');
    const lines = ['ALPHA_KEY', 'MID_KEY', 'ZED_KEY'].map(
      (name) => `          ${name}: \${{ secrets.${name} }}\n`,
    );
    expect(text).toContain(`        env:\n${lines.join('')}`);
    expect(text).not.toContain('__');
  });

  it('maps the env names only environments.yml uses, with the checks', () => {
    const environments = `environments:
  production:
    baseUrl: '{{env.BASE_URL}}'
    variables:
      apiKey: '{{env.API_KEY}}'
    headers:
      authorization: 'Basic {{env.BASIC_AUTH}}'
`;
    const github = run({ ...quiet, 'environments.yml': environments });
    const lines = ['ALPHA_KEY', 'API_KEY', 'BASE_URL', 'BASIC_AUTH', 'ZED_KEY'].map(
      (name) => `          ${name}: \${{ secrets.${name} }}
`,
    );
    expect(readFileSync(join(github.root, githubPath), 'utf8')).toContain(
      `        env:
${lines.join('')}`,
    );
    const gitlab = run({ 'environments.yml': environments }, MonitorRunnerTarget.gitlab);
    const text = readFileSync(join(gitlab.root, gitlab.outcome.writtenPaths[0] ?? ''), 'utf8');
    expect(text).toContain('API_KEY, BASE_URL, BASIC_AUTH');
  });

  it("maps config.yml's heartbeat URL variables as secret slots", () => {
    const settings = 'heartbeat: { url: "{{env.HB_URL}}", failUrl: "{{env.HB_FAIL_URL}}" }\n';
    const { root } = run({ ...quiet, 'config.yml': settings });
    const lines = ['ALPHA_KEY', 'HB_FAIL_URL', 'HB_URL', 'ZED_KEY'].map(
      (name) => `          ${name}: \${{ secrets.${name} }}\n`,
    );
    expect(readFileSync(join(root, githubPath), 'utf8')).toContain(
      `        env:\n${lines.join('')}`,
    );
  });

  it('restores and saves the state cache with a run-unique key', () => {
    const { root } = run(quiet);
    const text = readFileSync(join(root, githubPath), 'utf8');
    expect(text).toContain('actions/cache/restore@v4');
    expect(text).toContain('actions/cache/save@v4');
    expect(text).toContain('if: always()');
    expect(
      text.match(/key: stainlex-monitor-state-1\.2\.3-\$\{\{ github\.run_id \}\}/g),
    ).toHaveLength(2);
    expect(text).toContain(
      'restore-keys: |\n            stainlex-monitor-state-1.2.3-\n            stainlex-monitor-state-\n',
    );
  });

  it('keeps the HTML run report as a 7-day artifact', () => {
    const github = run(quiet);
    const githubText = readFileSync(join(github.root, githubPath), 'utf8');
    expect(githubText).toContain(
      [
        '      - uses: actions/upload-artifact@043fb46d1a93c77aae656e7c1c64a875d1fc6a0a # v7.0.1',
        '        if: always()',
        '        with:',
        '          name: stainlex-monitor-report',
        '          path: .stainlex/monitor-report.html',
        '          retention-days: 7',
      ].join('\n'),
    );
    const gitlab = run(quiet, MonitorRunnerTarget.gitlab);
    const gitlabText = readFileSync(
      join(gitlab.root, gitlab.outcome.writtenPaths[0] ?? ''),
      'utf8',
    );
    expect(gitlabText).toContain(
      [
        '  artifacts:',
        '    when: always',
        '    paths:',
        '      - .stainlex/monitor-report.html',
        '    expire_in: 7 days',
      ].join('\n'),
    );
  });

  it('offers the history and the dashboard as commented lines, with OIDC credentials, in both templates', () => {
    const github = readFileSync(join(run(quiet).root, githubPath), 'utf8');
    expect(github).toContain('# id-token: write');
    expect(github).toContain('# - uses: aws-actions/configure-aws-credentials@v4');
    expect(github).toContain(
      '--history s3://REPLACE-WITH-THE-BUCKET/history --dashboard s3://REPLACE-WITH-THE-BUCKET/dashboard',
    );
    const gitlabRun = run(quiet, MonitorRunnerTarget.gitlab);
    const gitlab = readFileSync(
      join(gitlabRun.root, gitlabRun.outcome.writtenPaths[0] ?? ''),
      'utf8',
    );
    expect(gitlab).toContain('# id_tokens:');
    expect(gitlab).toContain('# AWS_ROLE_ARN: REPLACE-WITH-THE-ROLE-ARN');
    expect(gitlab).toContain('--dashboard s3://REPLACE-WITH-THE-BUCKET/dashboard');
    for (const text of [github, gitlab]) {
      // Opt-in: no uncommented line turns the history or the dashboard on.
      const uncommented = text
        .split(String.fromCharCode(10))
        .filter((line) => !line.trimStart().startsWith('#'));
      expect(uncommented.filter((line) => /--history|--dashboard/.test(line))).toEqual([]);
    }
  });

  it('never overwrites an existing workflow', () => {
    const first = run(quiet);
    const original = readFileSync(join(first.root, githubPath), 'utf8');
    const second = run(quiet, MonitorRunnerTarget.github, first.root);
    expect(second.outcome.isFailing).toBe(true);
    expect(second.outcome.writtenPaths).toEqual([]);
    expect(second.outcome.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Monitor/InitTargetExists',
    ]);
    expect(readFileSync(join(first.root, githubPath), 'utf8')).toBe(original);
  });

  it('warns on a 1-minute check', () => {
    const { outcome } = run({
      'a.monitor.yml': check('a', '{ every: 1m }', ['KEY']),
      'b.monitor.yml': check('b', '{ cron: "*/2 * * * *" }', ['KEY']),
      'c.monitor.yml': check('c', '{ every: 5m }', ['KEY']),
    });
    const warnings = outcome.diagnostics.filter(
      (diagnostic) => diagnostic.code === 'Monitor/ScheduleBelowRunnerMinimum',
    );
    expect(warnings).toHaveLength(2);
    expect(outcome.isFailing).toBe(false);
    expect(outcome.writtenPaths).toEqual([githubPath]);
  });

  it('writes the same bytes on two runs', () => {
    const files = { ...quiet, 'b.monitor.yml': check('b', '{ every: 10m }', ['MID_KEY']) };
    for (const ci of [MonitorRunnerTarget.github, MonitorRunnerTarget.gitlab]) {
      const first = run(files, ci);
      const second = run(files, ci);
      const path = first.outcome.writtenPaths[0] ?? '';
      expect(readFileSync(join(first.root, path))).toEqual(readFileSync(join(second.root, path)));
      expect(readFileSync(join(first.root, path), 'utf8')).not.toContain('\r');
    }
  });

  it('writes a GitLab job that runs on schedules and caches the state', () => {
    const { root, outcome } = run(quiet, MonitorRunnerTarget.gitlab);
    const text = readFileSync(join(root, outcome.writtenPaths[0] ?? ''), 'utf8');
    expect(text).toContain(`- if: '$CI_PIPELINE_SOURCE == "schedule"'`);
    expect(text).toContain('key: stainlex-monitor-state');
    expect(text).toContain('ALPHA_KEY, ZED_KEY');
    expect(text).toContain('--runner-interval "$STAINLEX_MONITOR_RUNNER_INTERVAL"');
  });
});
