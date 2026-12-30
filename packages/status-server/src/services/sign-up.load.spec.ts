import { ChangeActorKind, createStatusModule, IncidentState } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { pageOrigin, SubscriberWorld } from '../test-support/subscriber-world.spec-support.js';

/** How many people sign up in the minute. */
const signUpCount = 1_000;

/** How many of them the limit for the whole page lets through. */
const takenCount = 500;

/** After how many of them an incident is posted. */
const signUpsForEachPost = 200;

let world: SubscriberWorld;

beforeEach(async () => {
  world = await SubscriberWorld.open();
});

afterEach(async () => {
  await world.close();
});

describe('sign-up under load (F50, task 1786)', () => {
  it('posts an incident at the first try during 1,000 sign-ups a minute', async () => {
    // The admin's own connection, as a second process would have it.
    const { database, store } = await world.access.openServer();
    const { incidents } = createStatusModule(world.access.parts).createContentServices(store);
    let tries = 0;
    const writeBatch = database.writeBatch.bind(database);
    database.writeBatch = (batch): Promise<number[]> => {
      tries += 1;
      return writeBatch(batch);
    };
    const posts: Array<Promise<unknown>> = [];

    const signUps = Array.from({ length: signUpCount }, async (_, index) => {
      if (index % signUpsForEachPost === 0) {
        posts.push(
          incidents.open(
            {
              change: {
                id: `post ${String(index)}`,
                pageId: 'page',
                actor: { kind: ChangeActorKind.member, id: 'owner' },
              },
              seenRevision: null,
            },
            {
              state: IncidentState.investigating,
              name: `Outage ${String(index)}`,
              message: 'We are looking into this.',
              components: [],
            },
          ),
        );
        await posts.at(-1);
      }
      return world.signUp(`reader${String(index)}@example.com`, ['paymentsapi1'], {
        address: `10.1.${String(index >> 8)}.${String(index & 255)}`,
        headers: { Origin: pageOrigin },
      });
    });
    const answers = await Promise.all(signUps);
    await Promise.all(posts);

    expect(answers.filter(({ status }) => status === 303)).toHaveLength(takenCount);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(signUpCount - takenCount);
    expect(posts).toHaveLength(signUpCount / signUpsForEachPost);
    expect(tries).toBe(posts.length);
    expect(world.logLines).toEqual([
      expect.stringContaining('Sign-up for status updates is paused'),
    ]);
    expect(await world.listSubscribers()).toHaveLength(takenCount);
    expect(world.alerts).toHaveLength(1);
  }, 60_000);
});
