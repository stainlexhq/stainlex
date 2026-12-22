import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IClock } from '@stainlex/writer-kit';
import { afterEach, describe, expect, it } from 'vitest';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import type { IRunscopeImportRun } from '../interfaces/i-runscope-import-run.js';
import type { IRunscopeTestExport } from '../interfaces/i-runscope-test-export.js';
import { runImportPipeline } from '../test-support/runscope-import-pipeline.spec-support.js';

const authChainBucket = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..',
  '..',
  'test',
  'fixtures',
  'runscope',
  'auth-chain-bucket',
);
const fixedClock: IClock = { now: () => new Date('2026-12-11T00:00:00.000Z') };
const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

/**
 * Copies the auth-chain bucket to a scratch directory, lets the spec edit its tests, and plans its import.
 *
 * @param editTests - changes the parsed `tests.json` in place.
 * @param addFiles - writes more export files into the copy.
 * @returns the planned import.
 */
async function planEditedBucket(
  editTests: (tests: IRunscopeTestExport[]) => void,
  addFiles: (directory: string) => void = () => undefined,
): Promise<IRunscopeImportRun> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-planner-'));
  directories.push(directory);
  cpSync(authChainBucket, directory, { recursive: true });
  rmSync(join(directory, 'expected'), { recursive: true });
  const testsPath = join(directory, 'tests.json');
  const tests = JSON.parse(readFileSync(testsPath, 'utf8')) as IRunscopeTestExport[];
  editTests(tests);
  writeFileSync(testsPath, JSON.stringify(tests));
  addFiles(directory);
  return runImportPipeline(directory, fixedClock);
}

/** The text of one planned file. */
function plannedText(run: IRunscopeImportRun, path: string): string {
  return run.plannedFiles.find((file) => file.path === path)?.text ?? '';
}

const alertsEnvironment: IRunscopeEnvironment = {
  id: 'env-alerts',
  name: 'Alerts',
  initial_variables: { baseUrl: 'https://alerts.monitor.invalid' },
  emails: { notify_on: 'failures', recipients: [{ email: 'ops@example.com' }] },
  webhooks: ['https://hooks.monitor.invalid/SENTINEL_WEBHOOK_URL_7'],
  integrations: [{ integration_type: 'pagerduty', id: 'SENTINEL_ROUTING_KEY_0123456789abcdef' }],
};

/** Adds the `Alerts` environment and a schedule that runs every check in it. */
function addAlertsEnvironment(directory: string): void {
  writeFileSync(
    join(directory, 'environments', 'zz-alerts.json'),
    JSON.stringify(alertsEnvironment),
  );
  writeFileSync(
    join(directory, 'schedules.json'),
    JSON.stringify([{ environment_id: 'env-alerts', interval: '1h' }]),
  );
}

describe('RunscopeImportPlannerService alert channels (M17 task 1244)', () => {
  it('writes config.yml when absent, lists the channels in alerts and writes no secret', async () => {
    const run = await planEditedBucket(() => undefined, addAlertsEnvironment);

    const [header, ...channels] = plannedText(run, 'config.yml').split('\n');
    expect(header).toMatch(/^# Imported from Runscope bucket /u);
    expect(channels.join('\n')).toBe(
      [
        'channels:',
        '  alerts-email:',
        '    email:',
        '      smtp: "{{env.RUNSCOPE_SMTP_URL}}"',
        '      from: set-sender@example.invalid',
        '      to:',
        '        - ops@example.com',
        '  alerts-webhook:',
        '    webhook:',
        '      url: "{{env.RUNSCOPE_ALERTS_WEBHOOK_URL}}"',
        '      secret: "{{env.RUNSCOPE_ALERTS_WEBHOOK_SECRET}}"',
        '  alerts-pagerduty:',
        '    pagerduty:',
        '      routingKey: "{{env.RUNSCOPE_ALERTS_PAGERDUTY_ROUTING_KEY}}"',
        '',
      ].join('\n'),
    );
    expect(plannedText(run, 'basic-auth-admin.monitor.yml')).toMatch(
      /alerts:\n {2}- alerts-email\n {2}- alerts-webhook\n {2}- alerts-pagerduty/u,
    );
    expect(plannedText(run, 'runscope-import-report.md')).not.toContain('Add to config.yml');
    const leaked = run.plannedFiles.filter((file) =>
      /SENTINEL_WEBHOOK_URL_7|SENTINEL_ROUTING_KEY/u.test(file.text),
    );
    expect(leaked).toEqual([]);
  });

  it('prints the channel block when config.yml exists and does not plan the file', async () => {
    const output = mkdtempSync(join(tmpdir(), 'stainlex-planner-out-'));
    directories.push(output);
    writeFileSync(join(output, 'config.yml'), 'history:\n  keepDays: 30\n');
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-planner-'));
    directories.push(directory);
    cpSync(authChainBucket, directory, { recursive: true });
    rmSync(join(directory, 'expected'), { recursive: true });
    mkdirSync(join(directory, 'environments'), { recursive: true });
    addAlertsEnvironment(directory);

    const run = await runImportPipeline(directory, fixedClock, output);

    expect(run.plannedFiles.map((file) => file.path)).not.toContain('config.yml');
    const report = plannedText(run, 'runscope-import-report.md');
    expect(report).toContain('## Add to config.yml');
    expect(report).toContain('  alerts-webhook:');
    expect(report).not.toMatch(/SENTINEL_WEBHOOK_URL_7|SENTINEL_ROUTING_KEY/u);
  });
});

describe('RunscopeImportPlannerService (final review B-I1 to B-I3)', () => {
  it('moves a value a later check flags out of an earlier check too', async () => {
    const laterFlagged = 'mysecretpassword12345';
    const run = await planEditedBucket((tests) => {
      const [first, , third] = tests;
      if (first?.steps[1] !== undefined && third?.steps[1] !== undefined) {
        first.steps[1].url = `{{baseUrl}}/profile?q=${laterFlagged}`;
        third.steps[1].headers = { 'X-Api-Key': [laterFlagged] };
      }
    });

    expect(run.plannedFiles.filter((file) => file.text.includes(laterFlagged))).toEqual([]);
    expect(plannedText(run, 'token-then-resource.monitor.yml')).toContain(
      '/profile?q={{env.RUNSCOPE_X_API_KEY}}',
    );
  });

  it('writes a later environment of a taken name as -2 and points scheduled checks at it', async () => {
    const run = await planEditedBucket(
      () => undefined,
      (directory) => {
        const production = JSON.parse(
          readFileSync(join(directory, 'environments', 'production.json'), 'utf8'),
        ) as IRunscopeEnvironment;
        const second: IRunscopeEnvironment = {
          ...production,
          id: 'env-production-2',
          initial_variables: { region: 'eu' },
        };
        writeFileSync(
          join(directory, 'environments', 'zz-production.json'),
          JSON.stringify(second),
        );
        writeFileSync(
          join(directory, 'schedules.json'),
          JSON.stringify([{ environment_id: 'env-production-2', interval: '1h' }]),
        );
      },
    );

    const environments = plannedText(run, 'environments.yml');
    expect(environments).toMatch(/^ {2}Production:$/mu);
    expect(environments).toMatch(/^ {2}Production-2:$/mu);
    expect(plannedText(run, 'basic-auth-admin.monitor.yml')).toContain('environment: Production-2');
    expect(run.items.map(({ reason }) => reason)).toContain(
      'An earlier environment is also named "Production", so this one is written as "Production-2".',
    );
  });

  it('reads a null description as absent, as a real export writes it', async () => {
    const run = await planEditedBucket((tests) => {
      const [first] = tests;
      if (first !== undefined) {
        first.description = null;
      }
    });

    const check = run.plannedFiles.find((file) => file.path === 'token-then-resource.monitor.yml');
    expect(check).toBeDefined();
    expect(check?.check).not.toHaveProperty('description');
  });

  it('maps subtests to use steps: an imported test by its trigger uuid, a missing one to a listed stub', async () => {
    const missingUuid = '00000000-0000-4000-8000-0000000000b2';
    const run = await planEditedBucket((tests) => {
      const [first, second] = tests;
      if (first !== undefined && second !== undefined) {
        second.trigger_url =
          'https://api.runscope.com/radar/00000000-0000-4000-8000-0000000000a1/trigger';
        first.steps.unshift(
          {
            step_type: 'subtest',
            test_uuid: '00000000-0000-4000-8000-0000000000a1',
            bucket_key: 'auth1',
          },
          { step_type: 'subtest', test_uuid: missingUuid, bucket_key: 'other1' },
        );
      }
    });

    const caller = run.plannedFiles.find((file) => file.path === 'token-then-resource.monitor.yml');
    expect(caller?.check?.steps.slice(0, 2)).toEqual([
      { use: 'basic-auth-admin' },
      { use: `runscope-test-${missingUuid}` },
    ]);
    const stub = run.plannedFiles.find(
      (file) => file.path === `runscope-test-${missingUuid}.monitor.yml`,
    );
    expect(stub?.check?.name).toBe(`runscope-test-${missingUuid}`);
    expect(stub?.text).toContain(missingUuid);
    expect(stub?.text).toContain('other1');
    const report = plannedText(run, 'runscope-import-report.md');
    expect(report).toContain('## Subtest targets to import');
    expect(report).toContain(`\`${missingUuid}\` in bucket \`other1\``);
    expect(report).toContain(
      "Import the target test, then point each `use:` at the imported check's name",
    );
    const subtestItems = run.items.filter(
      (item) => item.testName === 'token-then-resource' && (item.stepIndex ?? 9) < 2,
    );
    expect(subtestItems.map((item) => item.conversion)).toEqual([
      ImportConversion.withChanges,
      ImportConversion.manual,
    ]);
    expect(run.fidelity.map(({ test }) => test)).not.toContain(`runscope-test-${missingUuid}`);
  });

  it('stubs a subtest whose target is in the import but under another trigger uuid and no id, and says how to link it (fix round 5)', async () => {
    const run = await planEditedBucket((tests) => {
      const [first, second] = tests;
      if (first !== undefined && second !== undefined) {
        second.trigger_url =
          'https://api.runscope.com/radar/00000000-0000-4000-8000-0000000000f7/trigger';
        first.steps.unshift({
          step_type: 'subtest',
          test_uuid: '00000000-0000-4000-8000-0000000000e9',
          bucket_key: 'auth1',
        });
      }
    });

    const stub = 'runscope-test-00000000-0000-4000-8000-0000000000e9';
    expect(run.plannedFiles.map(({ path }) => path)).toContain(`${stub}.monitor.yml`);
    const report = plannedText(run, 'runscope-import-report.md');
    expect(report).toContain(
      "Import the target test, then point each `use:` at the imported check's name, or replace the stub file with the imported check and set its `name:` to the stub's name.",
    );
    expect(report).toContain(
      'Importing the target in the same run or exporting the whole bucket (Export Now on the bucket dashboard) may link it automatically (UNCONFIRMED',
    );
    expect(report).toContain(`a replacement keeps \`name: ${stub}\``);
  });

  it('matches a subtest by the test id the API detail carries, as the BlazeMeter spec shows', async () => {
    const run = await planEditedBucket((tests) => {
      const [first, second] = tests;
      if (first !== undefined && second !== undefined) {
        second.id = '00000000-0000-4000-8000-0000000000c3';
        first.steps.unshift({
          step_type: 'subtest',
          test_uuid: '00000000-0000-4000-8000-0000000000c3',
        });
      }
    });

    const caller = run.plannedFiles.find((file) => file.path === 'token-then-resource.monitor.yml');
    expect(caller?.check?.steps[0]).toEqual({ use: 'basic-auth-admin' });
    expect(run.context.subtestStubs).toEqual([]);
  });

  it('names a Runscope template function as needing attention, and moves nothing for it', async () => {
    const run = await planEditedBucket((tests) => {
      const step = tests[0]?.steps[0];
      if (step !== undefined) {
        step.url = '{{baseUrl}}/draw/?count={{random_int(1,20)}}';
      }
    });

    const found = run.items.filter((item) => item.reason.includes('{{random_int(1,20)}}'));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      testName: 'token-then-resource',
      stepIndex: 0,
      sourcePath: '/steps/0/url',
      conversion: ImportConversion.manual,
    });
    expect(found[0]?.action).toContain('variables.set');
    expect(
      run.context.movedSecrets.filter(({ sourcePath }) => sourcePath === '/steps/0/request/url'),
    ).toEqual([]);
    expect(plannedText(run, 'token-then-resource.monitor.yml')).toContain(
      '/draw/?count={{random_int(1,20)}}',
    );
    expect(plannedText(run, 'runscope-import-report.md')).toContain('Needs attention');
  });

  it('gives colliding and empty test names distinct check names, each named in the report', async () => {
    const run = await planEditedBucket((tests) => {
      const [first, second, third] = tests;
      if (first !== undefined && second !== undefined && third !== undefined) {
        first.name = 'Health';
        second.name = 'health';
        third.name = 'Привет';
      }
    });

    expect(run.plannedFiles.map(({ path }) => path).slice(0, 3)).toEqual([
      'health.monitor.yml',
      'health-2.monitor.yml',
      'test-3.monitor.yml',
    ]);
    const report = plannedText(run, 'runscope-import-report.md');
    expect(report).toContain('The Runscope test "health" becomes the check health-2.');
    expect(report).toContain('The Runscope test "Привет" becomes the check test-3.');
    expect(run.fidelity.map(({ test }) => test).sort()).toEqual(['health', 'health-2', 'test-3']);
  });
});

describe('RunscopeImportPlannerService, markers (M17 task 1243)', () => {
  /** A value only a Ghost Inspector step's own JSON holds; no marker may copy it. */
  const ghostValue = 'ghost-suite-7f3a9c';

  /** Puts a Ghost Inspector step, with a key the importer does not read, after the first step of the first test. */
  const addGhostStep = (tests: IRunscopeTestExport[]): void => {
    tests[0]?.steps.splice(
      1,
      0,
      Object.assign(
        { step_type: 'ghost-inspector', note: 'checkout UI' },
        { suite_id: ghostValue },
      ),
    );
  };

  it('writes a step marker where a Ghost Inspector step was', async () => {
    const run = await planEditedBucket(addGhostStep);
    const check = run.plannedFiles.find(({ path }) => path === 'token-then-resource.monitor.yml');

    expect(check?.check?.steps[1]).toEqual({
      note: 'checkout UI',
      unconverted: {
        from: 'runscope',
        stepType: 'ghost-inspector',
        sourcePath: '/steps/1/step_type',
        reason: 'A ghost-inspector step has no equivalent in phase 1.',
        action: 'Rebuild the step by hand, or run it in Runscope until it has an equivalent.',
      },
    });
    expect(check?.check?.steps[2]?.request).toBeDefined();
    const line = check?.text.split('\n').indexOf('    unconverted:') ?? -1;
    expect(plannedText(run, 'runscope-import-report.md')).toContain(
      `- \`token-then-resource.monitor.yml\` line ${line + 1}: \`/steps/1/step_type\``,
    );
  });

  it('copies no source JSON into a marker', async () => {
    const run = await planEditedBucket(addGhostStep);
    const checks = run.plannedFiles.filter(({ check }) => check !== null);
    const markers = checks.flatMap(({ check }) => [
      ...(check?.steps ?? []).flatMap((step) =>
        step.unconverted === undefined ? [] : [step.unconverted],
      ),
      ...(check?.unconverted ?? []),
    ]);

    expect(markers.map(({ sourcePath }) => sourcePath)).toContain('/0/steps/1/suite_id');
    for (const marker of markers) {
      const text = Object.values(marker).join('\n');
      expect(text).not.toContain(ghostValue);
      expect(text).not.toMatch(/[{[]\s*"/);
    }
    expect(checks.filter(({ text }) => text.includes(ghostValue))).toEqual([]);
  });
});
