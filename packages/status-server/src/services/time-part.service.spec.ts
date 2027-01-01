import {
  ChangeActorKind,
  ChangeTargetKind,
  createStatusModule,
  type IDowntime,
  type IDowntimeOpening,
  IncidentState,
  type IStatusStore,
} from '@stainlex/status';
import { recordedFeeds, recordingStartMs } from '@stainlex/status/test-support/recorded-feeds';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  hourMs,
  planDowntime,
  plannedStart,
  readDowntimeAt,
} from '../test-support/downtime-screens.spec-support.js';
import { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { FeedWorld } from '../test-support/feed-world.spec-support.js';
import { FakeHttpRequester } from '../test-support/tick-world.spec-support.js';
import { TimePartService } from './time-part.service.js';

const adminUrl = 'https://admin.example.com';
const slackWebhook = 'https://hooks.example.com/services/sentinel';

let screens: IncidentScreens;
let slack: FakeHttpRequester;
let logLines: string[];
let gate: { isOpen: boolean };

beforeEach(async () => {
  screens = await IncidentScreens.open();
  slack = new FakeHttpRequester();
  logLines = [];
  gate = { isOpen: true };
});
afterEach(async () => {
  await screens.close();
});

/** Starts a server: a second one, or the same one after a restart. */
async function startServer(hasSlack = true): Promise<TimePartService> {
  const { store } = await screens.access.openServer();
  return buildTimePart(store, hasSlack);
}

function buildTimePart(store: IStatusStore, hasSlack: boolean): TimePartService {
  const { access } = screens;
  const reportFailure = (line: string): void => void logLines.push(line);
  const catchUpGate = { isCaughtUp: (): Promise<boolean> => Promise.resolve(gate.isOpen) };
  return new TimePartService({
    ...{ reader: store.reader, adminUrl, reportFailure },
    clockServices: createStatusModule(access.parts).createClockServices(store, catchUpGate),
    alerts: access.buildServerModule().createTeamAlertService({
      ...{ store, reportFailure, httpRequester: slack, mailer: null },
      config: { adminUrl, ...(hasSlack ? { teamAlerts: { slackWebhook } } : {}) },
    }),
  });
}

/** Sets the clock of every server. */
function goToTime(atMs: number): void {
  const { clock } = screens.access;
  clock.advance(atMs - clock.now().getTime());
}

/** @returns the messages Slack got since the last call, without the name of who speaks. */
function takeMessages(): string[] {
  return slack.requests.splice(0).map(({ body }) => {
    const text = typeof body === 'string' ? body : new TextDecoder().decode(body ?? undefined);
    return (JSON.parse(text) as { text: string }).text.replace('Status page: ', '');
  });
}

/** @returns each update of a downtime: its state, its time and its text. */
function listUpdates({ updates }: IDowntime): Array<[string, string, string]> {
  return updates.map(({ state, displayAt, body }) => [
    ...([state, new Date(displayAt).toISOString().slice(11, 16), body] as const),
  ]);
}

/** Plans the downtime of the tests, on 10 January from 22:00 to 23:00, and gives it as it is. */
async function plan(parts: Partial<IDowntimeOpening> = {}): Promise<() => Promise<IDowntime>> {
  const address = await planDowntime(screens, parts);
  return () => readDowntimeAt(screens, address);
}

describe('the steps of the clock (F50, task 1754)', () => {
  it('writes one line to the log about a downtime that its step does not move (task 1805)', async () => {
    const { id } = await readDowntimeAt(screens, await planDowntime(screens));
    const time = await startServer();
    goToTime(plannedStart + 1_000);
    await time.run();
    const { change } = screens.asMember('owner');
    await screens.access.server.store.contentWrites.write({
      seenRevision: null,
      change: {
        ...{ ...change, id: 'set back', action: 'change', writtenTexts: [] },
        target: { kind: ChangeTargetKind.incident, id },
      },
      plan: () =>
        Promise.resolve({
          statements: [
            { sql: "UPDATE incident SET state = 'scheduled' WHERE id = ?1", values: [id] },
            {
              sql: "DELETE FROM incidentUpdate WHERE incidentId = ?1 AND state <> 'scheduled'",
              values: [id],
            },
          ],
          replacedTexts: [],
        }),
    });

    await time.run();
    await time.run();

    expect(logLines.filter((line) => line.includes(id))).toEqual([
      `Status/StepWithoutEffect: the clock has taken a step of the planned downtime ${id} before, and it is not where that leads. Set its state by hand.`,
    ]);
  });

  it('does not start downtime that was cancelled from a laptop', async () => {
    const read = await plan();
    const { id } = await read();
    gate.isOpen = false;
    goToTime(plannedStart + 5 * 60_000);
    const server = await startServer();
    await server.run();
    expect((await read()).state).toBe('scheduled');

    // The command wrote it at 21:50, while the server was off; now it is taken in.
    await screens.content.downtimes.update(
      screens.asMember('laptop', ChangeActorKind.emergency),
      id,
      { state: IncidentState.cancelled, displayAt: plannedStart - 10 * 60_000 },
    );
    gate.isOpen = true;
    await server.run();

    expect(listUpdates(await read()).map(([state, at]) => [state, at])).toEqual([
      ['scheduled', '14:12'],
      ['cancelled', '21:50'],
    ]);
    expect(takeMessages()).toEqual([]);
  });

  it('records a missed step with its planned time', async () => {
    const read = await plan();
    goToTime(plannedStart + 5 * hourMs);
    const server = await startServer();

    await server.run();

    expect(listUpdates(await read()).slice(1)).toEqual([
      ['in_progress', '22:00', 'The planned start of this maintenance has passed.'],
      ['completed', '23:00', 'The planned time for this maintenance is over.'],
    ]);
    const [message = '', ...others] = takeMessages();
    expect(others).toEqual([]);
    expect(message).toContain('Recorded late: Database upgrade');
    expect(message).toContain(
      'Start: planned for 2027-01-10 22:00 UTC, recorded at 2027-01-11 03:00 UTC.',
    );
    expect(message).toContain('End: planned for 2027-01-10 23:00 UTC');
    await (await startServer()).run();
    expect(takeMessages()).toEqual([]);
  });

  it('marks downtime that never started as ended, not confirmed', async () => {
    const address = await planDowntime(screens, { isStartAutomatic: false });
    goToTime(plannedStart + hourMs + 30_000);

    await (await startServer()).run();

    expect(listUpdates(await readDowntimeAt(screens, address)).slice(1)).toEqual([
      ['completed', '23:00', 'The planned time for this maintenance is over.'],
    ]);
    const messages = takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Ended, not confirmed: Database upgrade');
  });

  it('names the waiting steps and offers to do them now', async () => {
    const read = await plan();
    const { id } = await read();
    gate.isOpen = false;
    goToTime(plannedStart + 60_000);
    const server = await startServer();
    await server.run();
    // The gate is shut for a moment at every start.
    expect(takeMessages()).toEqual([]);

    screens.wait(5);
    await server.run();
    await server.run();

    expect((await read()).state).toBe('scheduled');
    const messages = takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Waiting for you: Database upgrade');
    expect(messages[0]).toContain('Start, planned for 2027-01-10 22:00 UTC, is not done yet.');
    expect(messages[0]).toContain(`${adminUrl}/downtime/${id}`);
    expect(logLines).toHaveLength(1);
    expect(logLines[0]).toMatch(/^Status\/NotCaughtUp: .*Database upgrade.*Start, planned for/);
  });

  it('takes the other steps and tells the team when one step fails', async () => {
    const broken = await planDowntime(screens, { name: 'Broken' });
    const read = await plan();
    await screens.access.server.database.writeBatch([
      {
        sql: `CREATE TRIGGER broken BEFORE UPDATE ON incident WHEN NEW.state = 'in_progress'
  AND NEW.id = '${broken.replace('/downtime/', '')}' BEGIN SELECT RAISE(ABORT, 'broken'); END`,
        values: [],
      },
    ]);
    goToTime(plannedStart + hourMs / 2);

    await expect((await startServer()).run()).rejects.toThrow();

    expect((await read()).state).toBe('in_progress');
    expect(takeMessages()).toEqual([expect.stringContaining('Recorded late: Database upgrade')]);
  });
});

describe('what the team is told as time goes by (F50, task 1754)', () => {
  it('reminds the team after 3, 6, 12 and 24 hours, then daily', async () => {
    const openedAt = screens.access.clock.now().getTime();
    const address = await screens.openIncident({ startedAt: openedAt - 9 * hourMs });
    const server = await startServer();

    const heard: Array<[number, string]> = [];
    for (let hours = 0; hours <= 73; hours += 0.5) {
      goToTime(openedAt + hours * hourMs);
      await server.run();
      heard.push(...takeMessages().map((text): [number, string] => [hours, text]));
    }

    expect(heard.map(([hours, text]) => [hours, text.split(':')[0]])).toEqual([
      [3, 'Open for 3 hours'],
      [6, 'Open for 6 hours'],
      [12, 'Open for 12 hours'],
      [24, 'Open for 24 hours'],
      [48, 'Open for 2 days'],
      [72, 'Open for 3 days'],
    ]);
    expect(heard[0]?.[1]).toContain(`${adminUrl}${address}`);
  });

  it('repeats no reminder after a restart', async () => {
    await screens.openIncident();
    await screens.openDraft();
    screens.wait(7 * 60);
    const servers = [await startServer(), await startServer()];

    // Only the last reminder of those that were missed, and from one of two servers.
    await Promise.all(servers.map((server) => server.run()));
    expect(takeMessages()).toEqual([expect.stringContaining('Open for 7 hours')]);
    await (await startServer()).run();
    expect(takeMessages()).toEqual([]);
  });

  it('counts anew when an incident is opened again', async () => {
    const address = await screens.openIncident();
    const { id } = await screens.read(address);
    const server = await startServer();
    screens.wait(4 * 60);
    await server.run();
    const say = (state: IncidentState): Promise<unknown> =>
      screens.content.incidents.update(screens.asMember('owner'), id, { state, message: 'News.' });
    await say(IncidentState.resolved);
    screens.wait(48 * 60);
    await say(IncidentState.investigating);
    takeMessages();

    await server.run();
    expect(takeMessages()).toEqual([]);
    screens.wait(3 * 60);
    await server.run();
    expect(takeMessages()).toEqual([expect.stringContaining('Open for 3 hours')]);
  });

  it('tells again what no channel took, and keeps quiet without a channel', async () => {
    await screens.openIncident();
    screens.wait(3 * 60);
    const server = await startServer();
    slack.status = 500;
    await server.run();
    expect(takeMessages().filter((text) => text.startsWith('Open'))).toHaveLength(1);

    slack.status = 200;
    screens.wait(1);
    await server.run();
    expect(takeMessages().filter((text) => text.startsWith('Open'))).toHaveLength(1);

    screens.wait(3 * 60);
    logLines = [];
    await (await startServer(false)).run();
    expect(logLines).toEqual([]);
  });

  it('tells the team three hours before downtime, and again when it is moved', async () => {
    const read = await plan({ isStartAutomatic: false });
    const { id } = await read();
    const server = await startServer();
    goToTime(plannedStart - 3 * hourMs - 1);
    await server.run();
    expect(takeMessages()).toEqual([]);
    goToTime(plannedStart - 3 * hourMs);
    await server.run();
    await server.run();
    const messages = takeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('Downtime starts soon: Database upgrade');
    expect(messages[0]).toContain('It does not start by itself.');

    const window = {
      scheduledFor: plannedStart + hourMs,
      scheduledUntil: plannedStart + 2 * hourMs,
    };
    await screens.content.downtimes.change(screens.asMember('owner'), id, window);
    screens.wait(60);
    await server.run();
    expect(takeMessages()).toHaveLength(1);
  });

  it('does not tell the team of downtime that was added just before it starts', async () => {
    const nowMs = screens.access.clock.now().getTime();
    await plan({ scheduledFor: nowMs + hourMs, scheduledUntil: nowMs + 2 * hourMs });

    await (await startServer()).run();

    expect(takeMessages()).toEqual([]);
  });
});

describe('the end of downtime over the checks of the monitor (F50, task 1754)', () => {
  const [startMinute, endMinute] = [5, 35];
  const at = (minute: number): number => recordingStartMs + minute * 60_000;
  let world: FeedWorld;
  beforeEach(async () => {
    world = await FeedWorld.open();
  });
  afterEach(async () => {
    await world.close();
  });

  /** Plans downtime that the failure outlasts, and gives it as it is. */
  async function planUpgrade(): Promise<() => Promise<IDowntime>> {
    const { content } = world.screens;
    const { id: componentId } = await world.screens.find('Payments API');
    const { target } = await content.downtimes.open(world.screens.asMember('owner'), {
      ...{ name: 'Database upgrade', message: 'Planned.', componentIds: [componentId] },
      ...{ scheduledFor: at(startMinute), scheduledUntil: at(endMinute) },
    });
    return async () => {
      const downtime = await content.downtimes.read('page', target.id);
      if (downtime === null) throw new Error('the downtime is missing');
      return downtime;
    };
  }

  /** @returns the messages about the downtime. The failure that outlasts it has a draft, with messages of its own. */
  function takeDowntimeMessages(): string[] {
    return world.takeMessages().filter((text) => text.includes('Database upgrade'));
  }

  it('stays in progress and asks when the checks still fail at the end', async () => {
    const read = await planUpgrade();
    await world.play(recordedFeeds.outlastsMaintenance, 1, endMinute + 2);

    expect((await read()).state).toBe('in_progress');
    const messages = takeDowntimeMessages();
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('The time is over, but checks still fail: Database upgrade');
    expect(messages[0]).toContain('Payments API still fails. Planned to end at 2026-12-29 10:35');

    await world.play(recordedFeeds.outlastsMaintenance, endMinute + 3, 72);
    // The first run that passes is at 11:10, and the server looks 20 seconds later.
    expect((await read()).updates.at(-1)).toMatchObject({
      ...{ state: 'completed', body: 'The maintenance is finished.' },
      displayAt: at(70) + 20_000,
    });
    expect(takeDowntimeMessages()).toEqual([]);
  });

  it('reads the monitor before it ends anything after a stop', async () => {
    const read = await planUpgrade();
    await world.play(recordedFeeds.outlastsMaintenance, 1, 9);
    expect((await world.readSignal())?.state).toBe('passing');

    // The server was off from then until after the planned end.
    await world.play(recordedFeeds.outlastsMaintenance, endMinute + 1, endMinute + 1);

    expect((await read()).state).toBe('in_progress');
  });
});
