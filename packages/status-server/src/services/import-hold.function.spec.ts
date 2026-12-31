import type { IStatusStore, PublishPassService } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportStep } from '../enums/import-step.enum.js';
import { ImportWorld } from '../test-support/import-world.spec-support.js';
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
        publish: (): Promise<never> => {
          passCount += 1;
          return Promise.resolve() as Promise<never>;
        },
      }),
      catchUp: { prepare: (): Promise<boolean> => Promise.resolve(true) },
    },
    parts,
  );
});

afterEach(() => world.close());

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
});
