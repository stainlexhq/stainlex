import { type IStatusMailOutcome, StatusMailVerdict } from '@stainlex/status';
import { afterEach, describe, expect, it } from 'vitest';

import { testEmailPath } from '../constants/test-email-path.constant.js';
import { MailTestWorld, receive } from '../test-support/mail-test-world.spec-support.js';
import type { ScreenBrowser } from '../test-support/screen-browser.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

const worlds: MailTestWorld[] = [];

/** Opens a page with two subscribers, who wait for an update. */
async function openWorld(): Promise<MailTestWorld> {
  const world = await MailTestWorld.open(2);
  worlds.push(world);
  await world.queue.addUpdate('first');
  return world;
}

/** Sends the test email from the screen, and opens what comes next. */
async function sendTest(browser: ScreenBrowser, address = 'ada@example.com'): Promise<Response> {
  const answer = await browser.submit(testEmailPath, { action: 'send', address });
  await browser.open(testEmailPath);
  return answer;
}

/** @returns what a person reads on an answer. */
async function readAnswer(answer: Response): Promise<string> {
  const html = await answer.text();
  return readWords(html.slice(html.indexOf('<main')));
}

afterEach(async () => {
  await Promise.all(worlds.splice(0).map(({ queue }) => queue.close()));
});

describe('the test email and the send switch (F50, task 1793)', () => {
  it("sends the test email in the team's own colour, as every email", async () => {
    const world = await openWorld();
    await world.queue.run(`UPDATE page SET settingsJson = '{"accentColour":"#1f4fd6"}'`);
    await sendTest(await world.openScreen());

    expect(world.queue.provider.mails[0]?.html).toContain('<td bgcolor="#1f4fd6"');
  });

  it('keeps sending off until DKIM covers both headers', async () => {
    const world = await openWorld();
    const { provider } = world.queue;
    await world.sendQueue();
    expect(provider.mails).toEqual([]);

    const browser = await world.openScreen();
    expect(readWords(browser.html)).toContain('Readers can sign up as soon as this has passed.');
    expect((await sendTest(browser)).status).toBe(303);
    const [test] = provider.mails;
    expect(provider.mails).toHaveLength(1);
    expect(test).toMatchObject({
      to: 'ada@example.com',
      headers: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    });

    // The provider signs the message, but not both of the headers.
    const headers = receive(test, { signedNames: 'from:to:list-unsubscribe' });
    const refused = await browser.submit(testEmailPath, { action: 'check', headers });
    expect(refused.status).toBe(422);
    expect(await readAnswer(refused)).toContain(
      'The DKIM signature leaves out the headers for unsubscribing. Ask your email provider',
    );
    await world.sendQueue();
    expect(provider.mails).toHaveLength(1);
    expect(await world.findAll()).toMatchObject([
      { code: 'Status/SenderNotVerified', severity: 'error' },
    ]);

    const passed = await browser.submit(testEmailPath, {
      action: 'check',
      headers: receive(test),
    });
    expect(passed.headers.get('Location')).toBe(`${testEmailPath}?done=passed`);
    expect(readWords(await browser.open(`${testEmailPath}?done=passed`))).toContain(
      'The test has passed. Status updates by email are switched on.',
    );
    await world.sendQueue();
    expect(provider.mails.slice(1).map(({ to }) => to)).toEqual([
      'p1@example.com',
      'p2@example.com',
    ]);
    expect(await world.findAll()).toEqual([]);
  });

  it('stops before the next message when the switch goes off', async () => {
    const world = await openWorld();
    let asked = 0;
    // The queue is looked at, the run begins, one message goes; then it is off.
    const sendSwitch = { isOn: (): Promise<boolean> => Promise.resolve((asked += 1) <= 2) };
    await world.queue.buildSender(undefined, { sendSwitch }).run();
    expect(world.queue.provider.mails).toHaveLength(1);
    expect(await world.queue.readStates()).toContain('first to p2: waiting');
  });

  it('asks for another test when the sender in status.yml is another one', async () => {
    const world = await openWorld();
    const browser = await world.openScreen();
    await sendTest(browser);
    await browser.submit(testEmailPath, {
      ...{ action: 'check', headers: receive(world.queue.provider.mails[0]) },
    });
    expect(await world.findAll()).toEqual([]);

    const other = MailTestWorld.reopen(world.queue, {
      from: 'Larkmoor status <news@larkmoor.example>',
    });
    await other.sendQueue();
    expect(world.queue.provider.mails).toHaveLength(1);
    expect((await other.findAll()).map(({ code }) => code)).toEqual(['Status/SenderNotVerified']);
    // A test of the old sender proves nothing for the new one.
    expect((await other.openScreen()).html).not.toContain('name="headers"');
  });

  it('says what the provider said when the test email does not leave', async () => {
    const world = await openWorld();
    const browser = await world.openScreen();
    const refusal: IStatusMailOutcome = {
      ...{ verdict: StatusMailVerdict.pause, reason: '535 5.7.8 wrong password' },
    };
    world.queue.provider.answerWith(refusal);
    const answer = await browser.submit(testEmailPath, {
      ...{ action: 'send', address: 'ada@example.com' },
    });
    expect(answer.status).toBe(422);
    const words = await readAnswer(answer);
    expect(words).toContain('The test email was not sent. Your email provider said: 535 5.7.8');
    expect(words).toContain('Check smtpUrl in status.yml');
    expect(words).not.toContain('Paste the headers');
  });

  it('starts with the address of whoever looks, and takes no list of them', async () => {
    const world = await openWorld();
    const browser = await world.openScreen();
    expect(browser.html).toContain('value="ada@example.com"');
    const address = 'ada@example.com, bob@example.com';
    const answer = await browser.submit(testEmailPath, { action: 'send', address });
    expect(await readAnswer(answer)).toContain('This is not an email address.');
    expect(world.queue.provider.mails).toEqual([]);
  });

  it('leads to what is missing while status.yml has no email', async () => {
    const world = await openWorld();
    const send = await world.queue.access.openAdmin();
    const cookie = await world.queue.access.signIn('owner');
    const words = await readAnswer(await send({ path: testEmailPath, cookie }));
    expect(words).toContain('Write email and subscriberUrl into status.yml on the server');
  });
});
