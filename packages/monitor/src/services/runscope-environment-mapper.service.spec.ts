import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import { MonitorNotifyMode } from '../enums/monitor-notify-mode.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IMappedEnvironment } from '../interfaces/i-mapped-environment.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IRunscopeEnvironment } from '../interfaces/i-runscope-environment.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { RunscopeExportReaderService } from './runscope-export-reader.service.js';
import { environmentMapper } from './runscope-mapper.spec-support.js';

const here = dirname(fileURLToPath(import.meta.url));
const coverageEnvironments = join(
  here,
  '..',
  '..',
  '..',
  '..',
  'test',
  'fixtures',
  'runscope',
  'coverage-bucket',
  'environments',
);
const sentinels = new SecretSentinelScanner(9);
const shared: IRunscopeEnvironment = {
  id: 'env-shared',
  name: 'Shared',
  initial_variables: { baseUrl: 'https://shared.monitor.invalid', region: 'eu' },
  headers: { 'X-Team': ['payments'], Accept: ['application/json'] },
  retry_on_failure: true,
};
const production: IRunscopeEnvironment = {
  id: 'env-production',
  name: 'Production',
  parent_environment_id: 'env-shared',
  initial_variables: { region: 'us' },
  headers: { Accept: ['text/plain'] },
};

/** Maps the first environment of a list, the test environment, against the whole list. */
function mapFirst(environments: IRunscopeEnvironment[]): IMappedValue<IMappedEnvironment> {
  const [first] = environments;
  if (first === undefined) {
    throw new Error('mapFirst needs an environment');
  }
  return environmentMapper.mapEnvironment(first, environments, 'checkout');
}

/** The item at a JSON Pointer. */
function itemAt(items: readonly IImportItem[], sourcePath: string): IImportItem | undefined {
  return items.find((item) => item.sourcePath === sourcePath);
}

describe('RunscopeEnvironmentMapperService (mapping page sections 5 and 8)', () => {
  it('maps shared and test-specific environments to environments.yml entries named after them', () => {
    expect(mapFirst([shared]).value?.name).toBe('Shared');
    expect(mapFirst([{ id: 'env-1', initial_variables: {} }]).value?.name).toBe('env-1');
    const unnamed = mapFirst([{ initial_variables: {} }]);
    expect(unnamed.value).toBeNull();
    expect(unnamed.items[0]?.conversion).toBe(ImportConversion.manual);
  });

  it('merges a shared environment under the test environment', () => {
    const mapped = mapFirst([production, shared]);
    expect(mapped.value?.environment).toEqual({
      baseUrl: 'https://shared.monitor.invalid',
      variables: { region: 'us' },
      headers: { 'X-Team': 'payments', Accept: 'text/plain' },
    });
    expect(mapped.value?.checkSettings).toEqual({ retries: 1 });
    expect(itemAt(mapped.items, '/environments/0/parent_environment_id')?.conversion).toBe(
      ImportConversion.withChanges,
    );
    expect(itemAt(mapped.items, '/environments/1/retry_on_failure')).toBeDefined();
    expect(itemAt(mapped.items, '/environments/1/headers/X-Team')).toBeDefined();
    expect(itemAt(mapped.items, '/environments/1/headers/Accept')).toBeUndefined();
  });

  it('reports parent_environment_id naming an environment not imported as manual', () => {
    const mapped = mapFirst([production]);
    expect(itemAt(mapped.items, '/environments/0/parent_environment_id')?.conversion).toBe(
      ImportConversion.manual,
    );
  });

  it('maps initial_variables to environment variables, with changes', () => {
    const mapped = mapFirst([shared]);
    const { baseUrl, ...otherVariables } = shared.initial_variables;
    expect(mapped.value?.environment.baseUrl).toBe(baseUrl);
    expect(mapped.value?.environment.variables).toEqual(otherVariables);
    expect(itemAt(mapped.items, '/environments/0/initial_variables')?.conversion).toBe(
      ImportConversion.withChanges,
    );
  });

  it('maps retry_on_failure true to retries: 1, exact, and false to no retries', () => {
    const retried = mapFirst([shared]);
    expect(retried.value?.checkSettings.retries).toBe(1);
    expect(itemAt(retried.items, '/environments/0/retry_on_failure')?.conversion).toBe(
      ImportConversion.exact,
    );
    expect(itemAt(retried.items, '/environments/0/retry_on_failure')?.action).not.toBeNull();
    const once = mapFirst([{ ...shared, retry_on_failure: false }]);
    expect(once.value?.checkSettings.retries).toBeUndefined();
  });

  it('reports stop_on_failure as manual', () => {
    const mapped = mapFirst([{ ...shared, stop_on_failure: true }]);
    expect(itemAt(mapped.items, '/environments/0/stop_on_failure')?.conversion).toBe(
      ImportConversion.manual,
    );
  });

  it('reports verify_ssl false as manual and keeps verify_ssl true as exact', () => {
    const insecure = mapFirst([{ ...shared, verify_ssl: false }]);
    expect(itemAt(insecure.items, '/environments/0/verify_ssl')?.conversion).toBe(
      ImportConversion.manual,
    );
    const verified = mapFirst([{ ...shared, verify_ssl: true }]);
    expect(itemAt(verified.items, '/environments/0/verify_ssl')?.conversion).toBe(
      ImportConversion.exact,
    );
  });

  it('reports preserve_cookies true as manual and keeps false as exact', () => {
    const kept = mapFirst([{ ...shared, preserve_cookies: true }]);
    expect(itemAt(kept.items, '/environments/0/preserve_cookies')?.conversion).toBe(
      ImportConversion.manual,
    );
    const dropped = mapFirst([{ ...shared, preserve_cookies: false }]);
    expect(itemAt(dropped.items, '/environments/0/preserve_cookies')?.conversion).toBe(
      ImportConversion.exact,
    );
  });

  it('reports client_certificate as manual and never copies it', () => {
    const certificate = { certificate: 'CERT-SENTINEL', private_key: 'KEY-SENTINEL' };
    const mapped = mapFirst([{ ...shared, client_certificate: certificate }]);
    expect(itemAt(mapped.items, '/environments/0/client_certificate')?.conversion).toBe(
      ImportConversion.manual,
    );
    expect(JSON.stringify(mapped)).not.toMatch(/CERT-SENTINEL|KEY-SENTINEL/);
  });

  it('maps headers to environment-level request headers', () => {
    const mapped = mapFirst([shared]);
    expect(mapped.value?.environment.headers).toEqual({
      'X-Team': 'payments',
      Accept: 'application/json',
    });
  });

  it('maps auth per section 7: Basic auth to an Authorization header named after its environment', () => {
    const auth = { auth_type: 'basic', username: 'env-user', password: 'sk_live_SENTINEL_8' };
    const mapped = mapFirst([{ ...production, auth }, shared]);
    expect(mapped.value?.environment.headers?.Authorization).toBe(
      'Basic {{env.RUNSCOPE_PRODUCTION_BASIC_AUTH}}',
    );
    expect(itemAt(mapped.items, '/environments/0/auth')?.conversion).toBe(ImportConversion.exact);
    const inherited = mapFirst([production, { ...shared, auth }]);
    expect(inherited.value?.environment.headers?.Authorization).toBe(
      'Basic {{env.RUNSCOPE_SHARED_BASIC_AUTH}}',
    );
  });

  it("lets a test environment's basic auth win over a shared Authorization header", () => {
    const auth = { auth_type: 'basic', username: 'env-user', password: 'sk_live_SENTINEL_8' };
    const mapped = mapFirst([
      { ...production, auth },
      { ...shared, headers: { Authorization: ['Basic shared-credential'] } },
    ]);
    expect(mapped.value?.environment.headers?.Authorization).toBe(
      'Basic {{env.RUNSCOPE_PRODUCTION_BASIC_AUTH}}',
    );
  });

  it('reports regions and remote_agents as manual (section 8)', () => {
    const mapped = mapFirst([
      { ...shared, regions: ['us1', 'eu1'], remote_agents: [{ uuid: 'agent-1' }] },
    ]);
    expect(itemAt(mapped.items, '/environments/0/regions')?.conversion).toBe(
      ImportConversion.manual,
    );
    expect(itemAt(mapped.items, '/environments/0/remote_agents')?.conversion).toBe(
      ImportConversion.manual,
    );
  });

  it('maps emails, webhooks and integrations per section 9 to notify, slack and alerts', () => {
    const mapped = mapFirst([
      production,
      {
        ...shared,
        emails: { notify_on: 'failures' },
        webhooks: ['https://hooks.monitor.invalid/runscope'],
        integrations: [{ integration_type: 'slack', webhook_url: 'https://hooks.slack.com/x' }],
      },
    ]);
    expect(mapped.value?.checkSettings).toEqual({
      retries: 1,
      notify: MonitorNotifyMode.failures,
      slack: { webhook: '{{env.RUNSCOPE_SLACK_WEBHOOK}}' },
      alerts: ['shared-webhook'],
    });
    expect(mapped.value?.channels).toEqual({
      'shared-webhook': {
        webhook: {
          url: '{{env.RUNSCOPE_SHARED_WEBHOOK_URL}}',
          secret: '{{env.RUNSCOPE_SHARED_WEBHOOK_SECRET}}',
        },
      },
    });
    expect(itemAt(mapped.items, '/environments/1/webhooks/0')?.conversion).toBe(
      ImportConversion.withChanges,
    );
    expect(JSON.stringify(mapped)).not.toContain('hooks.monitor.invalid');
    expect(JSON.stringify(mapped)).not.toContain('hooks.slack.com');
  });

  it('never writes a Basic password, a certificate or a webhook URL from the coverage fixture', () => {
    const source = new RunscopeExportReaderService().read(
      ['production.json', 'shared.json', 'integrations-slack.json'].map((file) =>
        join(coverageEnvironments, file),
      ),
    );
    const mapped = source.environments.map((environment) =>
      environmentMapper.mapEnvironment(environment, source.environments, 'coverage'),
    );
    const leaked = JSON.stringify(mapped.map((entry) => entry.items));
    expect(sentinels.scanTexts([leaked])).toEqual([]);
    const written = JSON.stringify(mapped.map((entry) => entry.value));
    expect(written).not.toMatch(/sk_live_SENTINEL_8|SENTINEL_CERT|SENTINEL_KEY|SENTINEL_SLACK_9/);
  });
});
