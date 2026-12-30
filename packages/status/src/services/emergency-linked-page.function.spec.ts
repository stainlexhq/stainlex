import { afterEach, describe, expect, it, vi } from 'vitest';

import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import { PublishResult } from '../enums/publish-result.enum.js';
import type { IEmergencyRequest } from '../interfaces/i-emergency-request.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import {
  adminTime,
  createBrokenDayModel,
  EmergencyStore,
} from '../test-support/emergency-store.spec-support.js';
import {
  readFiles,
  readLive,
  readManifest,
  toBody,
} from '../test-support/publish-pass-fixture.spec-support.js';
import { ProcessSwitch } from '../test-support/process-switch.spec-support.js';
import { createLinkedPage } from '../test-support/site-model-parts.spec-support.js';
import { resolvePublishHeaders } from './publish-headers.function.js';

const minuteMs = 60_000;
const adminMs = Date.parse(adminTime);
const { majorOutage, operational, unknown } = LinkedPageState;

/** A line of which nothing was known before the admin broke either, one that is a link only, and two that were read. */
const linkedPages: ISiteLinkedPage[] = [
  createLinkedPage('cards', { logoKey: 'assets/cards.png', sinceMs: adminMs - 90 * minuteMs }),
  createLinkedPage('mail', { state: majorOutage, sinceMs: adminMs - 3 * minuteMs }),
  createLinkedPage('bank', {
    state: unknown,
    sinceMs: adminMs - 9 * minuteMs,
    stateBefore: operational,
  }),
  createLinkedPage('maps', { state: null, sinceMs: null }),
];

const updateRequest: IEmergencyRequest = {
  incidentId: 'outage000001',
  change: { action: EmergencyAction.addUpdate, fields: { message: 'Still looking.' } },
};

/** Says in `live.json` that a writer looked at the page. */
async function writeLive(store: EmergencyStore, checkedAt: string, writer: string): Promise<void> {
  const { serial } = await readManifest(store.target);
  const body = toBody(JSON.stringify({ serial, checkedAt, writer }));
  await store.target.write('live.json', body, resolvePublishHeaders('live.json'));
}

/** Opens a page with the list, which its admin confirmed for the last time four minutes after it had published it. */
async function openWithList(): Promise<EmergencyStore> {
  const store = await EmergencyStore.open({ ...createBrokenDayModel(), linkedPages });
  await writeLive(store, new Date(adminMs + 4 * minuteMs).toISOString(), 'admin');
  store.clock.nowMs = adminMs + 6 * minuteMs;
  return store;
}

/** @returns what the list says after somebody published without the admin. */
function toUnknown(sinceMs: number): ISiteLinkedPage[] {
  return linkedPages.map((line) =>
    line.state === null || line.state === unknown
      ? line
      : { ...line, state: unknown, sinceMs, stateBefore: line.state },
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the list of other status pages without the admin (F50, task 1855)', () => {
  it('publishes every linked state as unknown without the admin and calls no other host', async () => {
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    const store = await openWithList();
    const { publication } = await store.createPublisher().write(updateRequest);

    expect(publication?.result).toBe(PublishResult.published);
    const model = await store.readModel();
    expect(model.linkedPages).toEqual(toUnknown(adminMs + 4 * minuteMs));
    // The headline is about the components, and only about them.
    expect(model.overallStatus).toBe(createBrokenDayModel().overallStatus);
    const summary = (await readFiles(store.target)).get('api/v2/summary.json') ?? '';
    expect(summary).toContain('"linked_pages"');
    expect(summary).not.toMatch(/"url":"https:\/\/(cards|mail)[^}]*"status":"(operational|major)/);
    expect((await readManifest(store.target)).images).toEqual(['assets/cards.png']);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('takes the states away also when the command has nothing else to publish', async () => {
    const store = await openWithList();
    const outcome = await store.createPublisher().publish();

    expect(outcome.result).toBe(PublishResult.published);
    const { changedAtMs, linkedPages: published } = await store.readModel();
    expect(published).toEqual(toUnknown(adminMs + 4 * minuteMs));
    expect(changedAtMs).toBe(adminMs + 4 * minuteMs);
    // The next one finds nothing to change.
    expect((await store.createPublisher().publish()).result).toBe(PublishResult.unchanged);
  });

  it('shows no state either in what a command reads and rehearses', async () => {
    const store = await openWithList();
    const expected = toUnknown(adminMs + 4 * minuteMs);

    expect((await store.createPublisher().readPage()).linkedPages).toEqual(expected);
    const { page } = await store.createPublisher().rehearse(updateRequest);
    expect(page.linkedPages).toEqual(expected);
  });

  it('writes the change when live.json cannot be read', async () => {
    const store = await openWithList();
    const target = {
      ...new ProcessSwitch().wrapTarget(store.target),
      read: (key: string): ReturnType<typeof store.target.read> =>
        key === 'live.json' ? Promise.reject(new Error('Access denied.')) : store.target.read(key),
    };
    await store.createPublisher(1, target).write(updateRequest);

    const model = await store.readModel();
    expect(model.emergencyIds).toHaveLength(1);
    expect(model.linkedPages).toEqual(toUnknown(adminMs));
  });

  it('keeps the time of the first command when a second one publishes', async () => {
    const store = await openWithList();
    await store.createPublisher().write(updateRequest);
    expect(await readLive(store.target)).toMatchObject({ writer: 'cli' });
    store.clock.nowMs += 45 * minuteMs;
    await store.createPublisher(2).write(updateRequest);

    expect((await store.readModel()).linkedPages).toEqual(toUnknown(adminMs + 4 * minuteMs));
  });

  it('takes the time of the edition when live.json does not tell when the admin looked last', async () => {
    const lives = [
      [new Date(adminMs + 5 * minuteMs).toISOString(), 'cli'],
      ['soon', 'admin'],
      [new Date(adminMs - 900 * minuteMs).toISOString(), 'admin'],
    ] as const;
    for (const [checkedAt, writer] of lives) {
      const store = await openWithList();
      await writeLive(store, checkedAt, writer);
      await store.createPublisher().publish();
      expect((await store.readModel()).linkedPages, checkedAt).toEqual(toUnknown(adminMs));
    }
    // Not a time to come, from an admin whose clock was ahead.
    const store = await openWithList();
    await writeLive(store, new Date(adminMs + 900 * minuteMs).toISOString(), 'admin');
    await store.createPublisher().publish();
    expect((await store.readModel()).linkedPages).toEqual(toUnknown(store.clock.nowMs));
  });
});
