import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  AjvCompilingValidatorSource,
  JsonFileMonitorStateStore,
  MonitorCheckStatus,
  type IMonitorState,
} from '@stainlex/monitor';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FakeGcsServer } from './fake-gcs-server.spec-support.js';
import { GcsMonitorStateStore } from './gcs.monitor-state-store.js';
import { createGcsClient, FailingTokenProvider } from './gcs.spec-support.js';

const statePath = 'gs://state-bucket/monitor/monitor-state.json';
const objectName = 'monitor/monitor-state.json';

function stateOf(name: string, failures: number): IMonitorState {
  return {
    schemaVersion: 1,
    checks: [
      {
        name,
        lastRunAt: '2026-12-10T09:15:00.000Z',
        lastStatus: failures === 0 ? MonitorCheckStatus.passed : MonitorCheckStatus.failed,
        consecutiveFailures: failures,
        failingSince: null,
        scheduleIntervalMs: null,
      },
    ],
  };
}

describe('GcsMonitorStateStore (F48, M16 task 1040)', () => {
  let server: FakeGcsServer;
  let origin: string;
  let store: GcsMonitorStateStore;

  beforeEach(async () => {
    server = new FakeGcsServer();
    origin = await server.start();
    store = new GcsMonitorStateStore(createGcsClient(origin), new AjvCompilingValidatorSource());
  });

  afterEach(async () => {
    await server.stop();
  });

  it('reads a missing object as empty state with no problem', async () => {
    expect(await store.read(statePath)).toEqual({
      state: { schemaVersion: 1, checks: [] },
      problem: null,
      revision: null,
    });
  });

  it('creates the object only if absent', async () => {
    const outcome = await store.write(statePath, stateOf('a', 0), null);

    expect(outcome).toEqual({
      isWritten: true,
      problem: null,
      isConflict: false,
      revision: (await store.read(statePath)).revision,
    });
    const upload = server.requests.find((request) => request.method === 'POST');
    expect(upload?.query.get('ifGenerationMatch')).toBe('0');
    expect(upload?.authorization).toBe('Bearer fixed-token');

    const second = await store.write(statePath, stateOf('b', 0), null);
    expect(second.isConflict).toBe(true);
    expect(second.isWritten).toBe(false);
  });

  it('keeps the newer state and raises StateConflict', async () => {
    await store.write(statePath, stateOf('a', 0), null);
    const read = await store.read(statePath);
    expect(read.revision).not.toBeNull();

    server.seed('state-bucket', objectName, JSON.stringify(stateOf('newer', 2)));
    const outcome = await store.write(statePath, stateOf('mine', 1), read.revision);

    expect(outcome.isWritten).toBe(false);
    expect(outcome.isConflict).toBe(true);
    expect(outcome.problem).not.toBeNull();
    expect(server.textOf('state-bucket', objectName)).toContain('newer');
  });

  it('writes the bytes of the file store and reads them back with the generation', async () => {
    const written = stateOf('a', 0);
    await store.write(statePath, written, null);
    const fileBytes = await fileStoreBytes(written);

    expect(server.textOf('state-bucket', objectName)).toBe(fileBytes);
    const read = await store.read(statePath);
    expect(read.state).toEqual(written);
    expect(read.revision).toMatch(/^\d+$/);
  });

  it('answers isWritten false with a problem, never the body, when the write fails', async () => {
    server.failNextWriteWith = 500;

    const outcome = await store.write(statePath, stateOf('secret-name', 0), null);

    expect(outcome.isWritten).toBe(false);
    expect(outcome.isConflict).toBe(false);
    expect(outcome.problem).toContain('500');
    expect(outcome.problem).not.toContain('secret-name');
  });

  it('reads an unparseable object as empty state with a problem and its generation, never its text', async () => {
    const generation = server.seed('state-bucket', objectName, 'secret-body-text');

    const read = await store.read(statePath);

    expect(read.state).toEqual({ schemaVersion: 1, checks: [] });
    expect(read.problem).toBe('it is not valid JSON');
    expect(read.problem).not.toContain('secret-body-text');
    expect(read.revision).toBe(generation);
    expect(read.isAccessFailure).toBeUndefined();
    const outcome = await store.write(statePath, stateOf('healed', 0), read.revision);
    expect(outcome.isWritten).toBe(true);
  });

  it('reads a failed token as an access failure, never a rejection', async () => {
    const failing = new GcsMonitorStateStore(
      createGcsClient(origin, new FailingTokenProvider()),
      new AjvCompilingValidatorSource(),
    );

    const read = await failing.read(statePath);

    expect(read.isAccessFailure).toBe(true);
    expect(read.problem).toContain('metadata server');
    expect(read.revision).toBeNull();
  });

  it('reads an unreadable generation as an access failure without echoing the answer', async () => {
    server.seed('state-bucket', objectName, '{}');
    server.metadataBodyOverride = 'secret-body-text';

    const read = await store.read(statePath);

    expect(read.isAccessFailure).toBe(true);
    expect(read.problem).not.toContain('secret-body-text');
  });

  it('reads a 5xx as an access failure', async () => {
    server.seed('state-bucket', objectName, '{}');
    server.metadataBodyOverride = null;
    server.failNextReadWith = 503;

    const read = await store.read(statePath);

    expect(read.isAccessFailure).toBe(true);
    expect(read.problem).toContain('503');
  });

  it('answers isWritten false, never a rejection, when the token fails on a write', async () => {
    const failing = new GcsMonitorStateStore(
      createGcsClient(origin, new FailingTokenProvider()),
      new AjvCompilingValidatorSource(),
    );

    const outcome = await failing.write(statePath, stateOf('a', 0), null);

    expect(outcome.isWritten).toBe(false);
    expect(outcome.isConflict).toBe(false);
    expect(outcome.problem).toContain('metadata server');
  });
});

async function fileStoreBytes(state: IMonitorState): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'gcs-bytes-'));
  try {
    const path = join(directory, 'state.json');
    await new JsonFileMonitorStateStore(new AjvCompilingValidatorSource()).write(path, state, null);
    return await readFile(path, 'utf8');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
