import {
  createStatusModule,
  type IStatusConfig,
  type IStatusStore,
  toSignUpSettings,
} from '@stainlex/status';
import { fillFullDatabase, fullDatabasePageId } from '@stainlex/status/test-support/full-database';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AdminAccess } from '../test-support/admin-access.spec-support.js';
import {
  passMailTest,
  readerAddress,
  subscriberOrigin,
  SubscriberWorld,
} from '../test-support/subscriber-world.spec-support.js';

/** The public page and the subscriber port offer the sign-up only while mail can go out (F50, task 1793). */

const config = {
  subscriberUrl: 'https://status-mail.example.net',
  email: { from: 'status@example.com', smtpUrl: 'smtps://smtp.example.com', perSecond: 10 },
};
const formMark = 'https://status-mail.example.net/subscribe';

let access: AdminAccess;
let store: IStatusStore;
let target: InMemoryPublishTarget;

/** Opens a page that uses everything, with a store that is empty. */
async function openPage(): Promise<void> {
  access = await AdminAccess.open([]);
  ({ store } = access.server);
  await fillFullDatabase(access.server.database);
  target = new InMemoryPublishTarget(access.clock);
}

beforeEach(openPage);

afterEach(async () => {
  await access.close();
});

/** Publishes the page as a server with these settings does; gives its front page. */
async function publish(settings: Pick<IStatusConfig, 'email' | 'subscriberUrl'>): Promise<string> {
  const pass = createStatusModule(access.parts).createPublishPass({
    ...{ store, target, isEmergencyFile: null },
    settings: {
      ...{ pageId: fullDatabasePageId, publicUrl: 'https://status.example.com', generator: '1' },
      signUp: toSignUpSettings(settings),
    },
  });
  await pass.publish();
  return (await target.read('index.html'))?.text ?? '';
}

describe('the sign-up on the public page (F50, task 1793)', () => {
  it('has the form only once a test email has passed, and not for another sender', async () => {
    expect(await publish(config)).not.toContain(formMark);

    await passMailTest(store, config.email);
    expect(await publish(config)).toContain(formMark);

    const otherSender = { ...config.email, from: 'news@example.com' };
    expect(await publish({ ...config, email: otherSender })).not.toContain(formMark);
    const otherServer = { ...config.email, smtpUrl: 'smtps://mail.example.org' };
    expect(await publish({ ...config, email: otherServer })).not.toContain(formMark);
    const [count] = await store.reader.readAll<{ people: number }>({
      sql: 'SELECT COUNT(*) AS people FROM subscriber',
      values: [],
    });
    expect(count?.people).toBe(1);
  });

  it('is byte for byte the page without email until then', async () => {
    await publish(config);
    const withEmail = target;
    await access.close();
    // The same page anew, since each pass on one database has a number of its own.
    await openPage();
    await publish({});
    const toBytes = (files: InMemoryPublishTarget): string[] =>
      [...files.files]
        .map(([key, { bytes }]) => `${key} ${new TextDecoder().decode(bytes)}`)
        .sort();
    expect(toBytes(withEmail)).toEqual(toBytes(target));
    expect(toBytes(target).length).toBeGreaterThan(5);
  });
});

describe('the subscriber port while no test email has passed (F50, task 1793)', () => {
  let world: SubscriberWorld;
  afterEach(() => world.close());

  it('takes no sign-up and promises no mail', async () => {
    world = await SubscriberWorld.open();
    await world.switchOff();
    const answer = await world.signUp(readerAddress);
    expect(answer.status).toBe(404);
    expect(await answer.text()).toContain('Sign-up for status updates does not work right now.');
    expect(await world.listSubscribers()).toEqual([]);
    const asked = await world.send({
      ...{ method: 'POST', path: '/manage', form: { email: readerAddress } },
      headers: { Origin: subscriberOrigin },
    });
    expect(asked.status).toBe(404);
  });

  it('still lets people confirm, change and leave', async () => {
    world = await SubscriberWorld.open();
    await world.signUp(readerAddress);
    const { linkToken } = await world.readSubscriber();
    await world.switchOff();

    expect((await world.confirm(linkToken)).status).toBeLessThan(400);
    expect((await world.readSubscriber()).state).toBe('active');
    expect((await world.send({ path: `/manage/${linkToken}` })).status).toBe(200);
    const left = await world.send({ method: 'POST', path: `/leave/${linkToken}` });
    expect(left.status).toBe(200);
    // Nobody is asked for an address to which no link can be sent.
    expect(await left.text()).not.toContain('action="/manage"');
    expect(await world.listSubscribers()).toEqual([]);
  });
});
