import {
  type IStatusStore,
  LeaseName,
  type PublishPassService,
  PublishResult,
} from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportStep } from '../enums/import-step.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { noRestore, silentReports } from '../test-support/idle-publishing.spec-support.js';
import { ImportWorld } from '../test-support/import-world.spec-support.js';
import { readAccountWith } from '../test-support/statuspage-events.spec-support.js';
import { PublishingPartService } from './publishing-part.service.js';

const minuteMs = 60_000;

let world: ImportWorld;
let publishing: PublishingPartService;
let passCount: number;

beforeEach(async () => {
  world = await ImportWorld.open();
  passCount = 0;
  const { parts, server } = world.access;
  const store: IStatusStore = server.store;
  publishing = new PublishingPartService(
    store,
    {
      createPass: (): Pick<PublishPassService, 'publish'> => ({
        publish: (): ReturnType<PublishPassService['publish']> => {
          passCount += 1;
          return Promise.resolve({ result: PublishResult.unchanged, serial: 1, diagnostics: [] });
        },
      }),
      catchUp: noRestore,
    },
    parts,
    silentReports,
  );
});

afterEach(async () => {
  vi.restoreAllMocks();
  await world.close();
});

/** What the part tells of its progress is of no use here. */
const noteProgress = (): void => undefined;

/** Notes that the import is at a step. */
async function note(importId: string, step: ImportStep, state: ImportItemState): Promise<void> {
  const report = await world.previews.createReport(importId);
  if (report === null) throw new Error('There is no report.');
  const nowMs = world.access.clock.now().getTime();
  const times = { beganAtMs: nowMs, signAtMs: nowMs, stoppedAtMs: null };
  await world.staging.save(importId, [
    {
      ...{ kind: ImportItemKind.writing, externalId: 'page', state },
      document: { report, step, ...times, knownRows: [] },
    },
  ]);
}

describe('isPublishingHeld (F50, task 1808)', () => {
  it('publishes nothing between the components and the incidents, or the page would be green during an outage', async () => {
    const importId = await world.bringOver();
    await note(importId, ImportStep.incidents, ImportItemState.waiting);

    expect(await publishing.findUnpublishedRevision()).toBeNull();
    await publishing.run(noteProgress);
    expect(passCount).toBe(0);

    await note(importId, ImportStep.templates, ImportItemState.read);
    expect(await publishing.findUnpublishedRevision()).not.toBeNull();
    await publishing.run(noteProgress);
    expect(passCount).toBe(1);
  });

  it('does not keep the page from its readers for ever when an import never goes on', async () => {
    const importId = await world.bringOver();
    await note(importId, ImportStep.components, ImportItemState.waiting);

    world.access.clock.advance(11 * minuteMs);
    await publishing.run(noteProgress);

    expect(passCount).toBe(1);
  });

  it('holds while an import is at work again, but not for longer than twenty minutes', async () => {
    const importId = await world.bringOver();
    await note(importId, ImportStep.components, ImportItemState.waiting);
    const { clock, server } = world.access;
    const { leases } = server.store;

    clock.advance(15 * minuteMs);
    const lease = await leases.take(LeaseName.import);
    if (lease === null) throw new Error('Somebody has the lease.');
    await publishing.run(noteProgress);
    expect(passCount).toBe(0);

    clock.advance(6 * minuteMs);
    await leases.giveUp(lease);
    expect(await leases.take(LeaseName.import)).not.toBeNull();
    await publishing.run(noteProgress);
    expect(passCount).toBe(1);
  });

  it('publishes nothing of an import that begins while the store is listed', async () => {
    const { publishTarget } = world.access;
    const importId = await world.bringOver();
    const list = publishTarget.list.bind(publishTarget);
    const listing = vi.spyOn(publishTarget, 'list').mockImplementation(async (prefix) => {
      await note(importId, ImportStep.components, ImportItemState.waiting);
      return list(prefix);
    });

    await world.createPublishing().run(noteProgress);

    expect(listing).toHaveBeenCalled();
    expect(world.readFrontPage()).toBe('');
    listing.mockRestore();
    await note(importId, ImportStep.templates, ImportItemState.read);
    await world.createPublishing().run(noteProgress);
    expect(world.readFrontPage()).not.toBe('');
  });
});

describe('the public page while an import is stopped and tried again (F50, task 1808)', () => {
  it('never says that everything works while an incident is open at Statuspage', async () => {
    await world.close();
    const outage = ['component001', 'operational', 'major_outage'] as const;
    const said = [['investigating', '2026-12-31T07:00:00Z', outage]] as const;
    world = await ImportWorld.open(
      readAccountWith({ component001: 'major_outage' }, [
        { id: 'incident0001', name: 'Payments fail', status: 'investigating', said },
      ]),
    );
    const { clock, server } = world.access;
    const { database, store } = server;
    const { importId } = await world.read();
    const part = world.createPublishing();
    const pages: string[] = [];
    const publish = async (): Promise<void> => {
      await part.run(noteProgress);
      pages.push(world.readFrontPage());
    };
    // Each step of an import renews the lease. Up to a moment it takes a minute and a half, and then the page is due.
    const beganAtMs = clock.now().getTime();
    let slowUntilMs = beganAtMs;
    const renew = store.leases.renew.bind(store.leases);
    vi.spyOn(store.leases, 'renew').mockImplementation(async (lease) => {
      clock.advance(Math.min(1.5 * minuteMs, slowUntilMs - clock.now().getTime()));
      const isHeld = await renew(lease);
      await publish();
      return isHeld;
    });
    const write = (): Promise<unknown> =>
      world.importer.writer.write(importId, OldSubscriberChoice.keep, new AbortController().signal);
    await database.writeBatch([
      {
        sql: `CREATE TRIGGER broken BEFORE INSERT ON incident BEGIN SELECT RAISE(ABORT, 'broken'); END`,
        values: [],
      },
    ]);

    await expect(write()).rejects.toThrow('broken');
    clock.advance(9 * minuteMs);
    await publish();
    slowUntilMs = beganAtMs + 15 * minuteMs;
    await expect(write()).rejects.toThrow('broken');
    expect(clock.now().getTime()).toBe(slowUntilMs);
    await database.writeBatch([{ sql: 'DROP TRIGGER broken', values: [] }]);
    slowUntilMs += minuteMs;
    expect(await write()).not.toBeNull();
    await publish();

    expect(pages.some((page) => /all systems operational/i.test(page))).toBe(false);
    expect(pages.at(-1)).toContain('Payments fail');
  });
});
