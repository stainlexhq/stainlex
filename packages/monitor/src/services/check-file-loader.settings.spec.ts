import { describe, expect, it } from 'vitest';

import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { PagerDutySeverity } from '../enums/pagerduty-severity.enum.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';

/**
 * `monitors/config.yml`, the optional settings file (F48, M17 design §3.3, appendix §B; task 1202): its schema, its
 * literal-secret refusal, and a check's `alerts:` names.
 */
const loader = buildCheckFileLoader();

/** A check with one request step, as text. */
const minimalCheck = (name: string, extra = ''): string => `name: ${name}
${extra}steps:
  - request: { method: GET, path: /owners }
`;

/** The appendix §B example, verbatim. */
const appendixSettings = `channels:
  team-slack: { slack: { webhook: "{{env.SLACK_WEBHOOK}}" }, default: true }
  oncall:
    pagerduty: { routingKey: "{{env.PD_ROUTING_KEY}}", severity: error, dedupKeyPrefix: checkout }
  api-team-mail:
    email: { smtp: "{{env.SMTP_URL}}", from: monitor@example.com, to: [api-team@example.com] }
  incident-hook: { webhook: { url: "{{env.HOOK_URL}}", secret: "{{env.HOOK_SECRET}}" } }
heartbeat: { url: "{{env.HEARTBEAT_URL}}", failUrl: "{{env.HEARTBEAT_FAIL_URL}}" }
history: { keepDays: 30, failureDetailKept: 100 }
quorum: { minFailingLocations: 2 }
`;

describe('CheckFileLoaderService and monitors/config.yml', () => {
  it('loads no settings and changes nothing when config.yml is absent', () => {
    const files = { 'a.monitor.yml': minimalCheck('a') };
    const load = loader.load(writeMonitorDirectory(files));

    expect(load.settings).toEqual({});
    expect(load.diagnostics).toEqual([]);
    expect(load.checks.map((check) => check.file)).toEqual([
      { name: 'a', steps: [{ request: { method: 'GET', path: '/owners' } }] },
    ]);
  });

  it('loads the appendix example with no diagnostic', () => {
    const load = loader.load(
      writeMonitorDirectory({
        'config.yml': appendixSettings,
        'a.monitor.yml': minimalCheck('a', 'alerts: [oncall, api-team-mail]\n'),
      }),
    );

    expect(load.diagnostics).toEqual([]);
    expect(load.settings).toEqual({
      channels: {
        'team-slack': { slack: { webhook: '{{env.SLACK_WEBHOOK}}' }, default: true },
        oncall: {
          pagerduty: {
            routingKey: '{{env.PD_ROUTING_KEY}}',
            severity: PagerDutySeverity.error,
            dedupKeyPrefix: 'checkout',
          },
        },
        'api-team-mail': {
          email: {
            smtp: '{{env.SMTP_URL}}',
            from: 'monitor@example.com',
            to: ['api-team@example.com'],
          },
        },
        'incident-hook': { webhook: { url: '{{env.HOOK_URL}}', secret: '{{env.HOOK_SECRET}}' } },
      },
      heartbeat: { url: '{{env.HEARTBEAT_URL}}', failUrl: '{{env.HEARTBEAT_FAIL_URL}}' },
      history: { keepDays: 30, failureDetailKept: 100 },
      quorum: { minFailingLocations: 2 },
    });
    expect(load.checks[0]?.file.alerts).toEqual(['oncall', 'api-team-mail']);
  });

  it('refuses a literal routing key with LiteralSecret', () => {
    const literalKey = 'R0UT1NGKEYSENTINEL0000000000000';
    const load = loader.load(
      writeMonitorDirectory({
        'config.yml': `channels:\n  oncall:\n    pagerduty: { routingKey: ${literalKey} }\n`,
      }),
    );

    expect(load.settings).toEqual({});
    expect(load.diagnostics).toHaveLength(1);
    const [diagnostic] = load.diagnostics;
    expect(diagnostic).toMatchObject({
      code: 'Monitor/LiteralSecret',
      severity: DiagnosticSeverity.error,
    });
    expect(diagnostic?.location.config).toMatchObject({
      line: 3,
      keyPath: 'channels.oncall.pagerduty.routingKey',
    });
    expect(diagnostic?.location.config?.file.endsWith('config.yml')).toBe(true);
    expect(JSON.stringify(load.diagnostics)).not.toContain(literalKey);
  });

  it.each([
    ['a Slack webhook', 'channels:\n  s: { slack: { webhook: https://hooks.example.com/x } }\n'],
    [
      'an SMTP URL',
      'channels:\n  m: { email: { smtp: smtp://u:p@mail.example.com, from: a@example.com, to: [b@example.com] } }\n',
    ],
    [
      'a webhook secret',
      'channels:\n  w: { webhook: { url: "{{env.HOOK_URL}}", secret: whsec_literal } }\n',
    ],
    [
      'a heartbeat URL',
      'heartbeat: { url: "{{env.HEARTBEAT_URL}}", failUrl: https://hc.example.com/fail }\n',
    ],
    [
      'a templated value that is not the whole value',
      'heartbeat: { url: "https://hc.example.com/{{env.ID}}" }\n',
    ],
  ])('refuses %s that is not exactly {{env.NAME}}', (_case, settings) => {
    const load = loader.load(writeMonitorDirectory({ 'config.yml': settings }));

    expect(load.settings).toEqual({});
    expect(load.diagnostics.map(({ code, severity }) => `${code} ${severity}`)).toEqual([
      'Monitor/LiteralSecret error',
    ]);
  });

  it('raises AlertChannelUnknown for an unknown alerts name', () => {
    const load = loader.load(
      writeMonitorDirectory({
        'config.yml': appendixSettings,
        'a.monitor.yml': minimalCheck('a', 'alerts: [oncall, on-call]\n'),
        'b.monitor.yml': minimalCheck('b'),
      }),
    );

    expect(load.checks.map((check) => check.file.name)).toEqual(['b']);
    expect(load.diagnostics).toHaveLength(1);
    expect(load.diagnostics[0]).toMatchObject({
      code: 'Monitor/AlertChannelUnknown',
      severity: DiagnosticSeverity.error,
    });
    expect(load.diagnostics[0]?.message).toContain('"on-call"');
    expect(load.diagnostics[0]?.location.config).toMatchObject({ line: 2, keyPath: 'alerts[1]' });
  });

  it('raises AlertChannelUnknown for every alerts name when config.yml is absent', () => {
    const load = loader.load(
      writeMonitorDirectory({ 'a.monitor.yml': minimalCheck('a', 'alerts: [oncall]\n') }),
    );

    expect(load.checks).toEqual([]);
    expect(load.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'Monitor/AlertChannelUnknown',
    ]);
  });

  it.each([
    [
      'a schema error',
      'channels:\n  x: { slack: { webhook: "{{env.A}}" } }\nhistory: { keepDays: 401 }\n',
      'Monitor/CheckFileInvalid',
    ],
    [
      'a literal secret',
      'channels:\n  x: { slack: { webhook: https://hooks.example.com/x } }\n',
      'Monitor/LiteralSecret',
    ],
    ['a YAML syntax error', 'channels: [oops\n', 'Monitor/CheckFileInvalid'],
  ])(
    'keeps a check with alerts loaded when config.yml has %s, with no AlertChannelUnknown',
    (_case, settings, code) => {
      const load = loader.load(
        writeMonitorDirectory({
          'config.yml': settings,
          'a.monitor.yml': minimalCheck('a', 'alerts: [x]\n'),
        }),
      );

      expect(load.settings).toEqual({});
      expect(load.checks.map((check) => check.file.name)).toEqual(['a']);
      expect(new Set(load.diagnostics.map((diagnostic) => diagnostic.code))).toEqual(
        new Set([code]),
      );
      expect(
        load.diagnostics.every(
          (diagnostic) => diagnostic.location.config?.file.endsWith('config.yml') === true,
        ),
      ).toBe(true);
    },
  );

  it('loads alerts: [] as no channel, not even a default one', () => {
    const load = loader.load(
      writeMonitorDirectory({
        'config.yml': appendixSettings,
        'a.monitor.yml': minimalCheck('a', 'alerts: []\n'),
      }),
    );

    expect(load.diagnostics).toEqual([]);
    expect(load.checks[0]?.file.alerts).toEqual([]);
  });

  it('keeps both a slack route and alerts on one check', () => {
    const load = loader.load(
      writeMonitorDirectory({
        'config.yml': appendixSettings,
        'a.monitor.yml': minimalCheck(
          'a',
          'slack: { webhook: "{{env.TEAM_WEBHOOK}}" }\nalerts: [oncall]\n',
        ),
      }),
    );

    expect(load.diagnostics).toEqual([]);
    expect(load.checks[0]?.file).toMatchObject({
      slack: { webhook: '{{env.TEAM_WEBHOOK}}' },
      alerts: ['oncall'],
    });
  });

  it.each([
    [
      'a channel with two kinds',
      'channels:\n  x: { slack: { webhook: "{{env.A}}" }, webhook: { url: "{{env.B}}", secret: "{{env.C}}" } }\n',
    ],
    ['a channel with no kind', 'channels:\n  x: { default: true }\n'],
    [
      'a channel name outside the check-name pattern',
      'channels:\n  Team_Slack: { slack: { webhook: "{{env.A}}" } }\n',
    ],
    [
      'an unknown PagerDuty severity',
      'channels:\n  p: { pagerduty: { routingKey: "{{env.A}}", severity: fatal } }\n',
    ],
    ['keepDays over 400', 'history: { keepDays: 401 }\n'],
    ['failureDetailKept over 1,000', 'history: { failureDetailKept: 1001 }\n'],
    ['minFailingLocations of 20', 'quorum: { minFailingLocations: 20 }\n'],
    ['an unknown key', 'alerts: {}\n'],
    ['an empty file', ''],
  ])('refuses %s with CheckFileInvalid', (_case, settings) => {
    const load = loader.load(writeMonitorDirectory({ 'config.yml': settings }));

    expect(load.settings).toEqual({});
    expect(load.diagnostics.length).toBeGreaterThan(0);
    expect(new Set(load.diagnostics.map((diagnostic) => diagnostic.code))).toEqual(
      new Set(['Monitor/CheckFileInvalid']),
    );
  });
});
