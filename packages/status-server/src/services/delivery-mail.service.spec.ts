import type { IStatusMail, IStatusMailOutcome } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { accepted, DeliveryWorld } from '../test-support/delivery-world.spec-support.js';
import { until } from '../test-support/tick-world.spec-support.js';

/** What the sender puts in a mail from the database (F50, tasks 1790 and 1792). How it looks is `SubscriberMailService`'s. */

let world: DeliveryWorld;

beforeEach(async () => {
  world = await DeliveryWorld.open(1);
  await world.run(
    `INSERT INTO componentGroup (id, pageId, name, position, createdAt, updatedAt) VALUES ('eu', 'page', 'Europe', 0, 0, 0)`,
    `INSERT INTO component (id, pageId, groupId, name, position, ownStatus, createdAt, updatedAt) VALUES
      ('api', 'page', NULL, 'Payments API', 0, 'major_outage', 0, 0), ('hooks', 'page', 'eu', 'Webhooks', 1, 'operational', 0, 0)`,
    `INSERT INTO incidentComponent (incidentId, componentId, status) VALUES ('outage', 'api', 'major_outage')`,
  );
});

afterEach(async () => {
  await world.close();
});

/** Sends everything there is, and gives the one mail of it. */
async function sendOne(): Promise<IStatusMail> {
  await world.buildSender().run();
  const [mail] = world.provider.mails.splice(0);
  if (mail === undefined) throw new Error('Nothing was sent.');
  return mail;
}

/** @returns a rate that lets a message go only when the one before is over. */
function oneAtATime(): { waitForTurn: () => Promise<void> } {
  return {
    waitForTurn: async (): Promise<void> => {
      await until(async () => {
        const sending = await world.read("SELECT 1 FROM delivery WHERE state = 'sending'");
        return sending.length === 0;
      });
    },
  };
}

describe('DeliveryMailService (F50, tasks 1790 and 1792)', () => {
  it('sends the approved mail, as text and as HTML, with its own id and the links of its person', async () => {
    await world.addUpdate('first');
    await world.release();
    world.access.clock.advance(60_000);
    await world.addUpdate('second', 'identified');
    const { headers, html, messageId, subject, text, to } = await sendOne();

    expect({ messageId, subject, to }).toEqual({
      messageId: 'second.p1@status-mail.example.net',
      subject: 'Update: Payments fail (Acme)',
      to: 'p1@example.com',
    });
    for (const body of [text, html]) {
      expect(body).toContain('This is second.');
      expect(body).toContain('This is first.');
      expect(body).toContain('Payments API');
      expect(body).toContain('https://status.example.com/incidents/outage');
      expect(body).toContain('https://status-mail.example.net/manage/t1');
    }
    expect(text).toContain('is signed up for status updates about Acme.');
    expect(headers?.['List-Unsubscribe']).toBe('<https://status-mail.example.net/leave/t1>');
    expect(html).not.toContain('<img');
  });

  it('names what the person chose, and shows the logo of the page', async () => {
    await world.run(
      `UPDATE subscriber SET isWholePage = 0`,
      `INSERT INTO subscriberComponent (subscriberId, componentId) VALUES ('p1', 'hooks'), ('p1', 'api')`,
      `UPDATE page SET settingsJson = '{"logoKey":"assets/logo.png"}'`,
      `INSERT INTO incidentComponent (incidentId, componentId, status) VALUES ('outage', 'hooks', 'operational')`,
    );
    await world.addUpdate('first');
    await world.run(
      `UPDATE notice SET detailJson = '{"revision":0,"componentIds":["api","hooks"]}'`,
    );
    const { html, text } = await sendOne();

    expect(text).toContain('status updates about Acme: Payments API, Webhooks.');
    expect(html).toContain('<img src="https://status.example.com/assets/logo.png"');
  });

  it("has its links and its button in the team's own colour", async () => {
    await world.run(`UPDATE page SET settingsJson = '{"accentColour":"#1f4fd6"}'`);
    await world.addUpdate('first');
    const { html } = await sendOne();

    expect(html).toContain('<td bgcolor="#1f4fd6"');
    expect(html).not.toContain('bgcolor="#0e1a14"');
  });

  it('shows no note that is only for the team', async () => {
    await world.addUpdate('first');
    await world.run(
      `INSERT INTO incidentUpdate (id, incidentId, state, body, displayAt, createdAt, componentsJson, isPublic)
        VALUES ('note', 'outage', 'investigating', 'Between us.', 0, 0, '[]', 0)`,
    );
    const { html, text } = await sendOne();
    expect(`${text}${html ?? ''}`).not.toContain('Between us.');
  });

  it('reads the incident and the components once for everybody, and again after a change', async () => {
    await world.run(
      `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
        VALUES ('p2', 'page', 'email', 'p2@example.com', 'hash2', 'active', 1, 't2', 0, '{}'),
          ('p3', 'page', 'email', 'p3@example.com', 'hash3', 'active', 1, 't3', 0, '{}')`,
    );
    const { database } = world.access.server;
    const readAll = vi.spyOn(database, 'readAll');
    const countReads = (): number =>
      readAll.mock.calls.filter(([{ sql }]) => sql.includes('FROM component ')).length;
    world.provider.answer = async ({ to }): Promise<IStatusMailOutcome> => {
      if (to === 'p2@example.com') {
        await world.run(
          `UPDATE incidentUpdate SET body = 'Corrected.'`,
          `UPDATE page SET revision = revision + 1`,
        );
      }
      return accepted;
    };
    await world.addUpdate('first');
    await world.buildSender(undefined, { rate: oneAtATime() }).run();

    const texts = world.provider.mails.map(({ text }) => text);
    expect(texts.map((text) => text.includes('Corrected.'))).toEqual([false, false, true]);
    expect(countReads()).toBe(2);
  });
});
