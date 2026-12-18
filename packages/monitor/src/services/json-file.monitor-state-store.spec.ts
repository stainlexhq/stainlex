import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IMonitorState } from '../interfaces/i-monitor-state.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { JsonFileMonitorStateStore } from './json-file.monitor-state-store.js';

const directories: string[] = [];

function statePath(): string {
  const directory = mkdtempSync(join(tmpdir(), 'monitor-state-'));
  directories.push(directory);
  return join(directory, 'nested', 'monitor-state.json');
}

const state: IMonitorState = {
  schemaVersion: 1,
  checks: [
    {
      name: 'b',
      lastRunAt: '2026-12-10T09:15:00.000Z',
      lastStatus: MonitorCheckStatus.failed,
      consecutiveFailures: 3,
      failingSince: '2026-12-10T09:05:00.000Z',
      scheduleIntervalMs: 300000,
    },
    {
      name: 'a',
      lastRunAt: '2026-12-10T09:15:00.000Z',
      lastStatus: MonitorCheckStatus.passed,
      consecutiveFailures: 0,
      failingSince: null,
      scheduleIntervalMs: null,
    },
  ],
};

/** A state file as a pre-M17 CLI wrote it: no `openIncidents` anywhere. */
const preM17StateText = `{
  "schemaVersion": 1,
  "checks": [
    {
      "name": "a",
      "lastRunAt": "2026-12-10T09:15:00.000Z",
      "lastStatus": "passed",
      "consecutiveFailures": 0,
      "failingSince": null,
      "scheduleIntervalMs": null
    },
    {
      "name": "b",
      "lastRunAt": "2026-12-10T09:15:00.000Z",
      "lastStatus": "failed",
      "consecutiveFailures": 3,
      "failingSince": "2026-12-10T09:05:00.000Z",
      "scheduleIntervalMs": 300000
    }
  ]
}
`;

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('JsonFileMonitorStateStore (F48, task 937)', () => {
  it('reads an absent file as an empty state with no problem', async () => {
    expect(
      await new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()).read(statePath()),
    ).toEqual({
      state: { schemaVersion: 1, checks: [] },
      problem: null,
      revision: null,
    });
  });

  it('round-trips, sorts checks by name and leaves no temporary file', async () => {
    const path = statePath();
    const store = new JsonFileMonitorStateStore(new AjvCompilingValidatorSource());
    expect(await store.write(path, state, null)).toEqual({
      isWritten: true,
      problem: null,
      isConflict: false,
    });
    const text = readFileSync(path, 'utf8');
    expect(text.endsWith('}\n')).toBe(true);
    expect(text).not.toContain('\r');
    expect((await store.read(path)).state.checks.map((check) => check.name)).toEqual(['a', 'b']);
    expect(existsSync(`${path}.tmp`)).toBe(false);
  });

  it('returns StateUnreadable for a truncated file and an empty state', async () => {
    const path = statePath();
    const store = new JsonFileMonitorStateStore(new AjvCompilingValidatorSource());
    await store.write(path, state, null);
    writeFileSync(path, readFileSync(path, 'utf8').slice(0, 40));
    const outcome = await store.read(path);
    expect(outcome.state).toEqual({ schemaVersion: 1, checks: [] });
    expect(outcome.problem).toContain('not valid JSON');
    writeFileSync(path, '{"schemaVersion":2,"checks":[]}');
    expect((await store.read(path)).problem).toContain('state format');
    writeFileSync(path, 'secret-body-text');
    const echoed = await store.read(path);
    expect(echoed.problem).toBe('it is not valid JSON');
    expect(echoed.problem).not.toContain('secret-body-text');
  });

  it('reads a state without openIncidents', async () => {
    const path = statePath();
    const store = new JsonFileMonitorStateStore(new AjvCompilingValidatorSource());
    await store.write(path, { schemaVersion: 1, checks: [] }, null);
    writeFileSync(path, preM17StateText);
    expect(await store.read(path)).toEqual({
      state: { schemaVersion: 1, checks: [state.checks[1], state.checks[0]] },
      problem: null,
      revision: null,
    });
    await store.write(path, (await store.read(path)).state, null);
    expect(readFileSync(path, 'utf8')).toBe(preM17StateText);
  });

  it('round-trips openIncidents and refuses a repeated channel (M17 task 1221)', async () => {
    const path = statePath();
    const store = new JsonFileMonitorStateStore(new AjvCompilingValidatorSource());
    const [failing] = state.checks;
    const withIncident: IMonitorState = {
      schemaVersion: 1,
      checks: failing === undefined ? [] : [{ ...failing, openIncidents: ['oncall'] }],
    };
    await store.write(path, withIncident, null);
    expect((await store.read(path)).state).toEqual(withIncident);
    writeFileSync(path, readFileSync(path, 'utf8').replace('"oncall"', '"oncall", "oncall"'));
    expect((await store.read(path)).problem).toContain('state format');
  });

  it('never writes a response body or a secret', async () => {
    const path = statePath();
    const scanner = new SecretSentinelScanner();
    await new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()).write(path, state, null);
    await expect(scanner.scanFiles([path])).resolves.toEqual([]);
  });
});
