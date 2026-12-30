import { ChangeActorKind, createStatusModule, StatusMailVerdict } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { accepted, DeliveryWorld } from '../test-support/delivery-world.spec-support.js';

/** Which of several updates of one incident a person gets, when the team changes its mind meanwhile (F50, task 1790). */

let world: DeliveryWorld;

/** Takes the telling of an update back, as a person in the admin does. */
async function takeBack(updateId: string): Promise<void> {
  const { access } = world;
  const content = createStatusModule(access.parts).createContentServices(access.server.store);
  const actor = { kind: ChangeActorKind.member, id: null };
  const change = { id: `take back ${updateId}`, pageId: 'page', actor };
  await content.incidents.editUpdate({ change, seenRevision: null }, 'outage', updateId, {
    isTellingWanted: false,
  });
}

/** Leaves everybody with a delivery of `first` and of `second`, none of them sent. */
async function releaseBoth(): Promise<void> {
  await world.addUpdate('first');
  await world.release();
  world.access.clock.advance(1_000);
  await world.addUpdate('second');
  await world.release();
}

beforeEach(async () => {
  world = await DeliveryWorld.open(3);
});

afterEach(async () => {
  await world.close();
});

describe('the newest update of an incident (F50, task 1790)', () => {
  it('sends the earlier one after all when the newer is taken back in the middle of a run', async () => {
    await releaseBoth();
    let taken: Promise<void> | null = null;
    // The sender has read the queue by now, and has claimed nothing yet.
    const waitForTurn = (): Promise<void> => (taken ??= takeBack('second'));
    await world.buildSender(undefined, { rate: { waitForTurn } }).run();

    expect(await world.readStates()).toEqual([
      ...['first to p1: sent', 'first to p2: sent', 'first to p3: sent'],
    ]);
    expect(world.provider.mails).toHaveLength(3);
  });

  it('sends the earlier one after all when the newer could not be sent, and is taken back', async () => {
    await releaseBoth();
    world.provider.answerWith({ verdict: StatusMailVerdict.tryLater, reason: null });
    const sender = world.buildSender();
    await sender.run();
    expect((await world.readStates()).every((line) => line.endsWith(': waiting'))).toBe(true);
    expect(await sender.hasWork()).toBe(false);
    await takeBack('second');
    world.provider.mails.length = 0;
    world.provider.answerWith(accepted);
    await sender.run();

    expect(world.provider.mails.map(({ messageId = '' }) => messageId.split('.')[0])).toEqual([
      ...['first', 'first', 'first'],
    ]);
  });

  it('goes by the time of the updates and not by which notice was written first', async () => {
    await releaseBoth();
    await world.run("UPDATE incidentUpdate SET displayAt = 5 WHERE id = 'second'");
    await world.buildSender().run();

    expect(await world.readStates()).toEqual([
      ...['first to p1: sent', 'first to p2: sent', 'first to p3: sent'],
      ...['second to p1: replaced', 'second to p2: replaced', 'second to p3: replaced'],
    ]);
  });

  it('adds to what was counted when a notice goes out once more', async () => {
    await world.addUpdate('first');
    await world.run(`UPDATE notice SET countsJson = '{"refused":1,"sent":40}'`);
    await world.buildSender().run();

    expect(await world.read('SELECT countsJson FROM notice WHERE finishedAt IS NOT NULL')).toEqual([
      { countsJson: '{"refused":1,"sent":43}' },
    ]);
  });
});
