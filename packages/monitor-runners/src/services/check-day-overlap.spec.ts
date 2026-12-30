import {
  createRunHistoryProgress,
  GlobalTimer,
  RunHistoryService,
  type ICheckDay,
  type ICheckDayRead,
  type IMonitorStateWriteOutcome,
  type IRunHistoryStore,
} from '@stainlex/monitor';
import { afterEach, describe, expect, it } from 'vitest';

import { forEachCallOrder, type CallOrder } from './call-order.spec-support.js';
import type { IFakeGcsRequest } from './fake-gcs-server.spec-support.js';
import {
  buildCloudStorageHistory,
  cleanUpHistoryStores,
  historyStoreBuilders,
} from './history-stores.spec-support.js';
import { InMemoryR2Bucket } from './in-memory-r2.spec-support.js';
import { R2RunHistoryStore } from './r2.run-history-store.js';
import { buildDetail, specLocation } from './run-history.spec-support.js';

afterEach(cleanUpHistoryStores);

const date = '2026-12-29';
const startedAt = `${date}T10:00:00.000Z`;

/** Records a run of one failed check; gives the messages of its Warnings about the daily file. */
const recordRun = async (store: IRunHistoryStore, runId: string): Promise<string[]> => {
  const warnings = await new RunHistoryService().record(
    {
      report: {
        schemaVersion: 1,
        label: 'nightly',
        startedAt,
        finishedAt: startedAt,
        isFailing: true,
        checks: [buildDetail('a', startedAt, runId).check],
        notifications: [],
        diagnostics: [],
      },
      runId,
      location: specLocation,
      deliveries: [],
      heartbeat: null,
    },
    {
      store,
      history: 'history',
      keepDays: 30,
      failureDetailKept: 100,
      clock: { now: () => new Date(startedAt) },
      timer: new GlobalTimer(),
      redactionSet: { secrets: [] },
      progress: createRunHistoryProgress(),
    },
  );
  return warnings.map(({ message }) => message).filter((message) => message.includes('daily file'));
};

/** Whether a request to Cloud Storage reads or writes a daily file. */
const isDayRequest = ({ path, query }: IFakeGcsRequest): boolean =>
  path.includes('days%2F') || query.get('name')?.includes('/days/') === true;

/** A store of the kind named, and what makes its calls for a daily file wait for their turn. */
interface IOrderedStore {
  store: IRunHistoryStore;
  holdDayCalls: (order: CallOrder) => void;
}

/** Cloud Storage holds each request, as one read takes two; every other store reads a day in one call. */
const buildOrderedStore = async (
  name: string,
  build: () => Promise<IRunHistoryStore>,
): Promise<IOrderedStore> => {
  if (name === 'Cloud Storage') {
    const { store, server } = await buildCloudStorageHistory();
    return {
      store,
      holdDayCalls: (order): void => {
        server.beforeAnswer = (request): Promise<void> =>
          isDayRequest(request) ? order.hold() : Promise.resolve();
      },
    };
  }
  const store = await build();
  return {
    store,
    holdDayCalls: (order): void => {
      const [readDay, writeDay] = [store.readDay.bind(store), store.writeDay.bind(store)];
      store.readDay = async (...read): Promise<ICheckDayRead> => {
        await order.hold();
        return readDay(...read);
      };
      store.writeDay = async (...write): Promise<IMonitorStateWriteOutcome> => {
        await order.hold();
        return writeDay(...write);
      };
    },
  };
};

describe.each(Object.entries(historyStoreBuilders))(
  'runs that overlap in %s (F50 task 1708)',
  (name, build) => {
    it('counts both runs of a day whatever the order in which the store answers them', async () => {
      const orders = await forEachCallOrder(async (order) => {
        const { store, holdDayCalls } = await buildOrderedStore(name, build);
        await recordRun(store, 'r0');
        holdDayCalls(order);
        const warnings: string[] = [];
        await order.drive(
          ['r1', 'r2'].map((runId) => async (): Promise<void> => {
            warnings.push(...(await recordRun(store, runId)));
          }),
        );
        expect(warnings).toEqual([]);
        expect((await store.readDay(specLocation, date)).day?.checks.a?.failed).toBe(3);
        await cleanUpHistoryStores();
      });
      // Two runs of a read and a write each; Cloud Storage takes two requests for a read.
      expect(orders).toBe(name === 'Cloud Storage' ? 20 : 6);
    });
  },
);

describe('a store that takes one write a second of an object (F50 task 1708)', () => {
  it('counts a run whose write Cloud Storage refused for being too soon', async () => {
    const { store, server } = await buildCloudStorageHistory();
    let refusals = 1;
    server.beforeAnswer = (request): Promise<void> => {
      if (request.method === 'POST' && isDayRequest(request) && refusals > 0) {
        refusals -= 1;
        server.failNextWriteWith = 429;
      }
      return Promise.resolve();
    };
    expect(await recordRun(store, 'r1')).toEqual([]);
    expect((await store.readDay(specLocation, date)).day?.checks.a?.failed).toBe(1);
  });

  it('knows R2’s refusal by the number at the end of its message, and no other failure', async () => {
    const bucket = new InMemoryR2Bucket();
    const store = new R2RunHistoryStore(bucket, '');
    const day: ICheckDay = { schemaVersion: 1, countedRuns: [], checks: {} };
    bucket.failure = new Error(
      'put: Reduce your concurrent request rate for the same object. (10058)',
    );
    expect(await store.writeDay(specLocation, date, day, null)).toMatchObject({
      isWritten: false,
      isThrottled: true,
    });
    bucket.failure = new Error('put: We encountered an internal error. (10001)');
    expect(await store.writeDay(specLocation, date, day, null)).toEqual({
      isWritten: false,
      isConflict: false,
      problem: 'Error: put: We encountered an internal error. (10001)',
    });
  });
});
