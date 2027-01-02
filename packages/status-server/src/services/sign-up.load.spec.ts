import {
  ChangeActorKind,
  createStatusModule,
  IncidentState,
  type IStatusStatement,
} from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pageOrigin, SubscriberWorld } from '../test-support/subscriber-world.spec-support.js';
import { until } from '../test-support/tick-world.spec-support.js';

/** How many people sign up in the minute. */
const signUpCount = 1_000;

/** How many of them the limit for the whole page lets through. */
const takenCount = 500;

/** At which writes of the sign-ups, of which there are over 2,500, an incident is posted. */
const postsAtWrite: readonly number[] = [200, 700, 1_200, 1_700, 2_200];

let world: SubscriberWorld;

beforeEach(async () => {
  world = await SubscriberWorld.open(true, null, 50_000);
});

afterEach(async () => {
  vi.useRealTimers();
  await world.close();
});

describe('sign-up under load (F50, task 1786)', () => {
  it('posts an incident at the first try during 1,000 sign-ups a minute', async () => {
    // All come at once, which is worse than within a minute, and the time stands still: how long a slow machine needs for so many
    // is not asked here, and must not use up the time of a single answer.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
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
    const postIncident = (id: string): Promise<unknown> =>
      incidents.open(
        {
          change: { id, pageId: 'page', actor: { kind: ChangeActorKind.member, id: 'owner' } },
          seenRevision: null,
        },
        {
          state: IncidentState.investigating,
          name: `Outage ${id}`,
          message: 'We are looking into this.',
          components: [],
        },
      );

    const signUpDatabase = world.access.server.database;
    const writeSignUp = signUpDatabase.writeBatch.bind(signUpDatabase);
    let signUpWrites = 0;
    let areSignUpsOver = false;
    signUpDatabase.writeBatch = (batch): Promise<number[]> => {
      signUpWrites += 1;
      if (postsAtWrite.includes(signUpWrites)) posts.push(postIncident(String(signUpWrites)));
      return writeSignUp(batch);
    };
    // Between all that a post reads and what it writes, sign-ups are written.
    const readAll = database.readAll.bind(database);
    database.readAll = async <TRow>(statement: IStatusStatement): Promise<TRow[]> => {
      const rows = await readAll<TRow>(statement);
      const seenWrites = signUpWrites;
      await until(() => signUpWrites > seenWrites || areSignUpsOver);
      return rows;
    };

    const signUps = Array.from({ length: signUpCount }, (_, index) =>
      world.signUp(`reader${String(index)}@example.com`, ['paymentsapi1'], {
        address: `10.1.${String(index >> 8)}.${String(index & 255)}`,
        headers: { Origin: pageOrigin },
      }),
    );
    const answers = await Promise.all(signUps);
    areSignUpsOver = true;
    await Promise.all(posts);

    expect(answers.filter(({ status }) => status === 303)).toHaveLength(takenCount);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(signUpCount - takenCount);
    expect(posts).toHaveLength(postsAtWrite.length);
    expect(tries).toBe(posts.length);
    expect(world.logLines).toEqual([
      expect.stringContaining('Sign-up for status updates is paused'),
    ]);
    expect(await world.listSubscribers()).toHaveLength(takenCount);
    expect(world.alerts).toHaveLength(1);
  }, 60_000);
});
