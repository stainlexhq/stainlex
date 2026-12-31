import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { IApiIncident } from '../interfaces/i-api-incident.js';
import { ApiCalls, type ITestAnswer } from '../test-support/api-calls.spec-support.js';

/** The part of an answer that this is about. */
type ToldIncident = IApiIncident & { people_told?: number | null };

let api: ApiCalls;
beforeEach(async () => {
  api = await ApiCalls.open({ isMailOn: true });
  await api.screens.access.server.database.writeBatch([
    {
      sql: `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
  VALUES ('p1', 'page', 'email', 'ada@example.com', 'h1', 'active', 1, 't1', 0, '{}'),
    ('p2', 'page', 'email', 'bob@example.com', 'h2', 'active', 1, 't2', 0, '{}')`,
      values: [],
    },
  ]);
});
afterEach(async () => {
  await api.close();
});

/** Sends an incident, or a change of one. */
function send(
  method: string,
  path: string,
  incident: object,
  key = `${method} ${path}`,
): Promise<ITestAnswer<ToldIncident>> {
  const headers = { 'Idempotency-Key': key };
  return api.call<ToldIncident>({ method, path, body: { incident }, headers });
}

describe('telling people through the API (F50, task 1796)', () => {
  it('says how many people are told of a change, the same when asked again', async () => {
    const opening = { name: 'Down', status: 'investigating', body: 'We look.' };
    const first = await send('POST', '/incidents', opening);
    const again = await send('POST', '/incidents', opening);
    expect([first.body.people_told, again.body.people_told]).toEqual([2, 2]);

    api.screens.access.clock.advance(1_000);
    const path = `/incidents/${first.body.id}`;
    const quiet = { status: 'identified', body: 'Found.', deliver_notifications: false };
    expect((await send('PATCH', path, quiet)).body.people_told).toBe(0);
    api.screens.access.clock.advance(1_000);
    expect((await send('PATCH', path, { name: 'Other' }, 'name')).body.people_told).toBe(0);
    expect((await api.call<ToldIncident>({ path })).body).not.toHaveProperty('people_told');
  });

  it('keeps what people are told of planned downtime', async () => {
    const plan = {
      ...{ name: 'Upgrade', body: 'Planned.', scheduled_remind_prior: false },
      ...{ scheduled_for: '2026-01-02T00:00:00Z', scheduled_until: '2026-01-02T01:00:00Z' },
      auto_transition_deliver_notifications_at_end: false,
    };
    const { body } = await send('POST', '/incidents', plan);
    expect(body).toMatchObject({
      ...{ people_told: 2, scheduled_remind_prior: false },
      auto_transition_deliver_notifications_at_start: true,
      auto_transition_deliver_notifications_at_end: false,
    });
    api.screens.access.clock.advance(1_000);
    const more = { scheduled_remind_prior: true };
    const changed = await send('PATCH', `/incidents/${body.id}`, more);
    expect(changed.body).toMatchObject({ people_told: 0, scheduled_remind_prior: true });
  });

  it('counts whom a component that joins without a message brings, before and after the first mails went', async () => {
    const [first, second] = await api.screens.content.components.list('page');
    if (first === undefined || second === undefined) throw new Error('no components');
    await api.screens.access.server.database.writeBatch([
      {
        sql: `INSERT INTO subscriber (id, pageId, channel, address, addressHash, state, isWholePage, linkToken, createdAt, consentJson)
  VALUES ('p3', 'page', 'email', 'cy@example.com', 'h3', 'active', 0, 't3', 0, '{}')`,
        values: [],
      },
      { sql: "INSERT INTO subscriberComponent VALUES ('p3', ?1)", values: [second.id] },
    ]);
    for (const [isReleased, expected] of [
      [true, 1],
      [false, 3],
    ] as const) {
      const plan = {
        ...{ name: 'Upgrade', body: 'Planned.', component_ids: [first.id] },
        ...{ scheduled_for: '2027-02-02T00:00:00Z', scheduled_until: '2027-02-02T01:00:00Z' },
      };
      const opened = await send('POST', '/incidents', plan, `open ${String(isReleased)}`);
      expect(opened.body.people_told).toBe(2);
      if (isReleased) {
        await api.screens.access.server.database.writeBatch([
          { sql: 'UPDATE notice SET fannedOutAt = createdAt', values: [] },
        ]);
      }
      api.screens.access.clock.advance(1_000);
      const path = `/incidents/${opened.body.id}`;
      const joining = { component_ids: [first.id, second.id] };
      const joined = await send('PATCH', path, joining);
      const again = await send('PATCH', path, joining);
      expect([joined.body.people_told, again.body.people_told]).toEqual([expected, expected]);
      api.screens.access.clock.advance(1_000);
    }
  });
});
