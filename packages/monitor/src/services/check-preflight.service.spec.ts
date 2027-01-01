import { KeyPathService } from '@stainlex/config';
import { beforeAll, describe, expect, it } from 'vitest';

import type { ICheckPreflight } from '../interfaces/i-check-preflight.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorApiModel } from '../interfaces/i-monitor-api-model.js';
import type { IPreflightScope } from '../interfaces/i-preflight-scope.js';
import { CheckFileDiagnosticService } from './check-file-diagnostic.service.js';
import { buildCheckFileLoader, writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { CheckPreflightService } from './check-preflight.service.js';
import { buildCardsApiModel } from './operation-model.spec-support.js';

const preflights = new CheckPreflightService(new CheckFileDiagnosticService(new KeyPathService()));
let cardsModel: IMonitorApiModel;

beforeAll(async () => {
  cardsModel = await buildCardsApiModel();
});

/** Loads the one check of a check-file text. */
function loadCheck(lines: readonly string[]): ILoadedCheck {
  const directory = writeMonitorDirectory({ 'flow.monitor.yml': [...lines, ''].join('\n') });
  const [check] = buildCheckFileLoader().load(directory).checks;
  if (check === undefined) {
    throw new Error('the check file did not load');
  }
  return check;
}

/** A scope with the environment and SDK model given and no environments file. */
function scopeOf(
  environment: Readonly<Record<string, string>>,
  apiModel: IMonitorApiModel | null,
): IPreflightScope {
  return { environment, environmentName: null, environmentsFile: null, apiModel };
}

describe('CheckPreflightService (F48, task 936)', () => {
  it('takes the base URL from the SDK model environment of the check', () => {
    const check = loadCheck([
      'name: flow',
      'environment: production',
      'steps:',
      '  - request: { method: GET, path: /cards }',
    ]);
    expect(preflights.requiresApiModel(check, scopeOf({}, null))).toBe(true);
    expect(preflights.preflight(check, scopeOf({}, cardsModel)).baseUrl).toBe(
      'https://api.cards.invalid',
    );
  });

  it('ignores an unset Slack webhook variable and redacts call credentials', () => {
    const check = loadCheck([
      'name: flow',
      'slack: { webhook: "{{env.SLACK_URL}}" }',
      'steps:',
      '  - call: cards.retrieve',
      '    with: { card_id: c1 }',
    ]);
    const preflight = preflights.preflight(
      check,
      scopeOf({ CARDS_TOKEN: 'tok-preflight-secret' }, cardsModel),
    );
    expect(preflight.missingEnvironmentNames).toEqual([]);
    expect(preflight.diagnostics).toEqual([]);
    expect(preflight.redactionSet.secrets.map(({ name }) => name)).toEqual(['CARDS_TOKEN']);
  });

  it('requires the env refs of the environment headers and variables and redacts them', () => {
    const check = loadCheck(['name: flow', 'environment: local', 'steps:', '  - pause: 1s']);
    const scope: IPreflightScope = {
      ...scopeOf({ API_TOKEN: 'tok-preflight-header' }, null),
      environmentsFile: {
        environments: {
          local: {
            baseUrl: 'http://127.0.0.1:9',
            headers: { Authorization: 'Bearer {{env.API_TOKEN}}' },
            variables: { key: '{{env.RS_KEY}}' },
          },
        },
      },
    };
    const preflight = preflights.preflight(check, scope);
    expect(preflight.missingEnvironmentNames).toEqual(['RS_KEY']);
    expect(preflight.diagnostics.map(({ code }) => code)).toEqual([
      'Monitor/EnvironmentVariableMissing',
    ]);
    expect(preflight.redactionSet.secrets.map(({ name }) => name)).toEqual(['API_TOKEN']);
  });

  it('counts an env ref that is set to an empty text as missing, in the check and in its environment', () => {
    const check = loadCheck([
      'name: flow',
      'environment: local',
      'steps:',
      '  - request: { method: GET, url: "http://127.0.0.1:9/x", query: { key: "{{env.STEP_KEY}}" } }',
    ]);
    const preflight = preflights.preflight(check, {
      ...scopeOf({ API_TOKEN: '', STEP_KEY: '' }, null),
      environmentsFile: {
        environments: { local: { headers: { Authorization: 'Bearer {{env.API_TOKEN}}' } } },
      },
    });
    expect(preflight.missingEnvironmentNames).toEqual(['API_TOKEN', 'STEP_KEY']);
    expect(preflight.diagnostics.map(({ message }) => message)).toEqual([
      'Check "flow" uses {{env.API_TOKEN}}, which is not set or empty; the check is skipped.',
      'Check "flow" uses {{env.STEP_KEY}}, which is not set or empty; the check is skipped.',
    ]);
  });

  /** Pre-flights a check that joins a path to the `baseUrl` given, in the environment `local`. */
  function preflightBaseUrl(
    baseUrl: string,
    environment: Readonly<Record<string, string>>,
    step = '  - request: { method: GET, path: /cards }',
  ): ICheckPreflight {
    const check = loadCheck(['name: flow', 'environment: local', 'steps:', step]);
    return preflights.preflight(check, {
      ...scopeOf(environment, null),
      environmentsFile: { environments: { local: { baseUrl } } },
    });
  }

  it('resolves the env refs of a baseUrl, allows its host and redacts the value', () => {
    const value = 'http://127.0.0.1:9/hidden';
    const preflight = preflightBaseUrl('{{env.API_BASE_URL}}/v1', { API_BASE_URL: value });
    expect(preflight.diagnostics).toEqual([]);
    expect(preflight.baseUrl).toBe(`${value}/v1`);
    expect(preflight.allowedHosts).toEqual(['127.0.0.1:9']);
    expect(preflight.redactionSet.secrets).toEqual([{ name: 'API_BASE_URL', value }]);
  });

  it.each([[{}], [{ API_BASE_URL: '' }]])(
    'names the field of a baseUrl whose variable is missing or empty: %o',
    (environment) => {
      const preflight = preflightBaseUrl('{{env.API_BASE_URL}}', environment);
      expect(preflight.missingEnvironmentNames).toEqual(['API_BASE_URL']);
      expect(preflight.diagnostics.map(({ code, message }) => ({ code, message }))).toEqual([
        {
          code: 'Monitor/EnvironmentVariableMissing',
          message:
            'Check "flow" uses {{env.API_BASE_URL}} in environments.local.baseUrl, which is not set or empty; the check is skipped.',
        },
      ]);
    },
  );

  it.each([
    ['a path', undefined],
    ['{{baseUrl}} in a url', '  - request: { method: GET, url: "{{baseUrl}}/cards" }'],
  ])('refuses another template than an env ref in a baseUrl read by %s', (_by, step) => {
    const preflight = preflightBaseUrl('https://{{region}}.example.test', {}, step);
    expect(preflight.baseUrl).toBeNull();
    expect(preflight.diagnostics.map(({ code, message }) => ({ code, message }))).toEqual([
      {
        code: 'Monitor/CheckFileInvalid',
        message:
          'Check "flow" uses the environment "local", and environments.local.baseUrl in environments.yml holds {{region}}: a baseUrl takes {{env.NAME}} and no other template. Write the URL out, or read it from an environment variable; the check is skipped.',
      },
    ]);
  });

  it.each([
    ['a variable without a scheme', '{{env.API_BASE_URL}}', { API_BASE_URL: 'api.hidden.test' }],
    ['a variable of another scheme', '{{env.API_BASE_URL}}', { API_BASE_URL: 'file:///hidden' }],
    ['a written one without a scheme', 'api.hidden.test', {}],
  ])(
    'refuses a baseUrl that is no http address, without its value: %s',
    (_case, url, environment) => {
      const { diagnostics } = preflightBaseUrl(url, environment);
      expect(diagnostics.map(({ code }) => code)).toEqual(['Monitor/CheckFileInvalid']);
      expect(diagnostics[0]?.message).toBe(
        'Check "flow" uses the environment "local", and environments.local.baseUrl in environments.yml gives no absolute http or https URL; the check is skipped.',
      );
    },
  );

  it('lets a check run that never reads the templated baseUrl of its environment', () => {
    const check = loadCheck([
      'name: flow',
      'environment: local',
      'steps:',
      '  - request: { method: GET, url: "http://127.0.0.1:9/x" }',
    ]);
    const { diagnostics } = preflights.preflight(check, {
      ...scopeOf({}, null),
      environmentsFile: { environments: { local: { baseUrl: '{{env.API_BASE_URL}}' } } },
    });
    expect(diagnostics).toEqual([]);
  });

  it('never requires the SDK model for a request with an absolute URL', () => {
    const check = loadCheck([
      'name: flow',
      'steps:',
      '  - request: { method: GET, url: "http://127.0.0.1:9/x" }',
    ]);
    expect(preflights.requiresApiModel(check, scopeOf({}, null))).toBe(false);
  });

  it('requires and redacts an env ref only a script reads (task 959)', () => {
    const check = loadCheck([
      'name: flow',
      'steps:',
      '  - request: { method: GET, url: "http://127.0.0.1:9/ping" }',
      `    scripts: { before: "variables.set('t', '{{env.SCRIPT_TOKEN}}')" }`,
    ]);
    expect(preflights.preflight(check, scopeOf({}, null)).missingEnvironmentNames).toEqual([
      'SCRIPT_TOKEN',
    ]);
    const { redactionSet } = preflights.preflight(
      check,
      scopeOf({ SCRIPT_TOKEN: 'script-only-secret' }, null),
    );
    expect(redactionSet.secrets).toEqual([{ name: 'SCRIPT_TOKEN', value: 'script-only-secret' }]);
  });

  it('allows the hosts of the base URL and of each url that resolves before the run (task 959)', () => {
    const check = loadCheck([
      'name: flow',
      'variables: { other: "http://127.0.0.2:8080" }',
      'steps:',
      '  - request: { method: GET, path: /cards }',
      '  - request: { method: GET, url: "{{other}}/x" }',
      '  - request: { method: GET, url: "{{fromStep}}/y" }',
      '  - request: { method: GET, url: "https://api.cards.invalid/z" }',
    ]);
    expect(preflights.preflight(check, scopeOf({}, cardsModel)).allowedHosts).toEqual([
      '127.0.0.2:8080',
      'api.cards.invalid',
    ]);
  });

  it('treats a spec server URL that is not absolute as unresolved (final review A-I1)', () => {
    const check = loadCheck(['name: flow', 'steps:', '  - request: { method: GET, path: /cards }']);
    const relativeModel: IMonitorApiModel = {
      ...cardsModel,
      spec: {
        ...cardsModel.spec,
        document: { ...cardsModel.spec.document, servers: [{ url: '/v1' }] },
      },
    };
    expect(preflights.preflight(check, scopeOf({}, relativeModel)).baseUrl).toBeNull();
  });

  it('skips a check whose environment resolves nowhere with Monitor/EnvironmentUnknown (final review A-I4)', () => {
    const check = loadCheck([
      'name: flow',
      'environment: stagng',
      'steps:',
      '  - request: { method: GET, url: "http://127.0.0.1:9/x" }',
    ]);
    expect(preflights.requiresApiModel(check, scopeOf({}, null))).toBe(true);
    for (const apiModel of [null, cardsModel]) {
      const preflight = preflights.preflight(check, scopeOf({}, apiModel));
      expect(preflight.diagnostics.map(({ code }) => code)).toEqual(['Monitor/EnvironmentUnknown']);
    }
    const typo: IPreflightScope = { ...scopeOf({}, cardsModel), environmentName: 'prodution' };
    const named = loadCheck(['name: flow', 'environment: production', 'steps:', '  - pause: 1s']);
    expect(preflights.preflight(named, scopeOf({}, cardsModel)).diagnostics).toEqual([]);
    expect(preflights.preflight(named, typo).diagnostics[0]?.message).toBe(
      'Check "flow" names the environment "prodution", which is neither in the environments file nor in the SDK model; the check is skipped.',
    );
  });
});
