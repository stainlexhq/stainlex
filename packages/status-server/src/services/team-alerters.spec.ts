import type { ISlackDelivery, ISlackDeliveryOutcome } from '@stainlex/monitor';
import { type IStatusMail, type IStatusMailOutcome, StatusMailVerdict } from '@stainlex/status';
import { describe, expect, it } from 'vitest';

import type { ITeamAlert } from '../interfaces/i-team-alert.js';
import type { ITeamAlertOutcome } from '../interfaces/i-team-alert-outcome.js';
import { EmailTeamAlerter } from './email.team-alerter.js';
import { SlackTeamAlerter } from './slack.team-alerter.js';

const webhookUrl = 'https://hooks.example.com/services/T0/B0/sentinel';
const alert: ITeamAlert = {
  title: 'Payments: 3 checks fail',
  text: 'Since 03:12 UTC.',
  link: 'https://admin.example.com/drafts/1?a=1&b=2',
};

/** Posts one alert to a Slack that answers as told. */
async function postToSlack(
  parts: Partial<ITeamAlert>,
  answer: Partial<ISlackDeliveryOutcome> = {},
): Promise<{ text: string; outcome: ITeamAlertOutcome }> {
  const deliveries: ISlackDelivery[] = [];
  const alerter = new SlackTeamAlerter(
    {
      post: (delivery): Promise<ISlackDeliveryOutcome> => {
        deliveries.push(delivery);
        const taken = { isDelivered: true, status: 200, retryAfterMs: null, reason: null };
        return Promise.resolve({ ...taken, ...answer });
      },
    },
    webhookUrl,
  );
  const outcome = await alerter.tell({ ...alert, ...parts });
  expect(deliveries.map((delivery) => delivery.webhookUrl)).toEqual([webhookUrl]);
  return { text: deliveries[0]?.body.text ?? '', outcome };
}

describe('SlackTeamAlerter (F50, task 1755)', () => {
  it('says what, since when and where to act', async () => {
    const { text, outcome } = await postToSlack({});

    expect(text).toBe(
      'Status page: Payments: 3 checks fail\nSince 03:12 UTC.\n' +
        '<https://admin.example.com/drafts/1?a=1&amp;b=2|Open the admin>',
    );
    expect(outcome).toEqual({ isDelivered: true, reason: null });
  });

  it('lets no mention, link or formatting out of a text', async () => {
    const { text } = await postToSlack({
      title: '<!channel> *now*\n_a_ card_payments',
      text: '<https://evil.example.com|Open> & `x` ~y~\n> quoted <@U1>',
      link: null,
    });

    expect(text).toBe(
      'Status page: &lt;!channel&gt; ∗now∗ ＿a＿ card_payments\n' +
        '&lt;https://evil.example.com|Open&gt; &amp; ˋxˋ ∼y∼\n› quoted &lt;@U1&gt;',
    );
  });

  it('cuts a long text without cutting an escape in two', async () => {
    const { text } = await postToSlack({ title: '&'.repeat(500), text: '', link: null });

    expect(text).toBe(`Status page: ${'&amp;'.repeat(149)}…`);
  });

  it.each(['javascript:alert(1)', 'not an address'])('leaves out the link %s', async (link) => {
    expect((await postToSlack({ link })).text).toBe(
      'Status page: Payments: 3 checks fail\nSince 03:12 UTC.',
    );
  });

  it('keeps a link inside its own markup', async () => {
    const { text } = await postToSlack({ link: 'https://admin.example.com/?q=<!here>|x' });

    expect(text.split('\n')[2]).toMatch(
      /^<https:\/\/admin\.example\.com\/[^<>|]*\|Open the admin>$/,
    );
  });

  it('gives a refusal as the outcome, without the webhook', async () => {
    const reason = `cannot reach ${webhookUrl}`;
    const { outcome } = await postToSlack({}, { isDelivered: false, status: null, reason });

    expect(outcome.isDelivered).toBe(false);
    expect(outcome.reason).toMatch(/^cannot reach \[/);
    expect(outcome.reason).not.toContain('example.com');
  });
});

describe('EmailTeamAlerter (F50, task 1755)', () => {
  /** Tells a team by a mailer that takes everything, and counts how many mails are on their way at once. */
  async function tellByEmail(
    addresses: readonly string[],
    parts: Partial<ITeamAlert> = {},
  ): Promise<{ mails: IStatusMail[]; mostAtOnce: number; outcome: ITeamAlertOutcome }> {
    const mails: IStatusMail[] = [];
    let atOnce = 0;
    let mostAtOnce = 0;
    const alerter = new EmailTeamAlerter(
      {
        send: async (mail): Promise<IStatusMailOutcome> => {
          mails.push(mail);
          atOnce += 1;
          mostAtOnce = Math.max(mostAtOnce, atOnce);
          await new Promise((resolve) => setImmediate(resolve));
          atOnce -= 1;
          return { verdict: StatusMailVerdict.accepted, reason: null };
        },
      },
      addresses,
    );
    const outcome = await alerter.tell({ ...alert, ...parts });
    return { mails, mostAtOnce, outcome };
  }

  it('sends one message per person', async () => {
    const { mails, outcome } = await tellByEmail([
      ...['anna@example.com', 'ben@example.com', 'anna@example.com'],
    ]);

    const subject = 'Status page: Payments: 3 checks fail';
    const text = 'Since 03:12 UTC.\n\nhttps://admin.example.com/drafts/1?a=1&b=2\n';
    expect(mails).toEqual([
      { to: 'anna@example.com', subject, text },
      { to: 'ben@example.com', subject, text },
    ]);
    expect(outcome).toEqual({ isDelivered: true, reason: null });
  });

  it('sends to a big team five at a time', async () => {
    const people = Array.from({ length: 12 }, (_, index) => `person-${String(index)}@example.com`);
    const { mails, mostAtOnce } = await tellByEmail(people);

    expect(mails.map(({ to }) => to)).toEqual(people);
    expect(mostAtOnce).toBe(5);
  });

  it('keeps the subject on one line', async () => {
    const { mails } = await tellByEmail(['anna@example.com'], { title: 'a\r\nBcc: b', link: null });

    expect(mails).toEqual([
      { to: 'anna@example.com', subject: 'Status page: a Bcc: b', text: 'Since 03:12 UTC.\n' },
    ]);
  });
});
