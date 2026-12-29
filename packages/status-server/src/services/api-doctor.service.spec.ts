import { NothingToTakeInService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IDoctorSources } from '../interfaces/i-doctor-options.js';
import { adminOrigin } from '../test-support/admin-access.spec-support.js';
import { ApiCalls } from '../test-support/api-calls.spec-support.js';
import { FakeDns } from '../test-support/doctor-world.spec-support.js';
import { FakeHttpRequester } from '../test-support/tick-world.spec-support.js';
import type { RequestHandlerService } from './request-handler.service.js';

/** What `GET P/doctor` answers. */
interface IApiDoctorReport {
  is_failing: boolean;
  checks: Array<{ name: string; findings: Array<{ code: string | null; next_step: string }> }>;
}

let api: ApiCalls;
let handler: RequestHandlerService;

beforeEach(async () => {
  api = await ApiCalls.open();
  const { access } = api.screens;
  const doctor: IDoctorSources = {
    config: { adminUrl: 'http://localhost:8480', trustedProxies: 0 },
    ...{ offParts: [], configDiagnostics: [] },
    stores: { page: null, backup: null, monitorHistory: [] },
    httpRequester: new FakeHttpRequester(),
    dnsLookup: new FakeDns(),
    hostDisk: { read: () => Promise.resolve({ freeBytes: 2 ** 40, networkKind: null }) },
    openReader: () => Promise.resolve(access.server.store.reader),
  };
  handler = await access.buildAdminHandler({ doctor, catchUpGate: new NothingToTakeInService() });
});

afterEach(async () => {
  await api.close();
});

/** Calls the running server. */
function call(key: string, headers: Record<string, string> = {}): Promise<Response> {
  const request = new Request(`${adminOrigin}/v1/pages/page/doctor`, {
    headers: { Authorization: `OAuth ${key}`, ...headers },
  });
  return handler.handle(request, '192.0.2.9');
}

describe('ApiDoctorService (F50, task 1774)', () => {
  it("gives the findings to an owner's key, and to no other", async () => {
    expect((await call(api.key)).status).toBe(403);
    const response = await call(await api.makeKey({ id: 'owner-key', scope: 'admin' }));
    const report = (await response.json()) as IApiDoctorReport;

    expect(response.status).toBe(200);
    // Nothing answers at the admin's address in this test.
    expect(report.is_failing).toBe(true);
    const wrong = report.checks.filter(({ findings }) => findings.length > 0);
    expect(wrong.map(({ findings }) => findings[0]?.code)).toEqual([
      'Status/AdminUnreachable',
      'Status/BackupMissing',
    ]);
    expect(wrong[1]?.findings[0]?.next_step).toContain('backupTo');
  });

  it('sees that a request came through a proxy', async () => {
    const key = await api.makeKey({ id: 'owner-key', scope: 'admin' });
    const response = await call(key, { 'X-Forwarded-For': '192.0.2.1' });

    expect(await response.text()).toContain('Status/ProxyNotTrusted');
  });
});
