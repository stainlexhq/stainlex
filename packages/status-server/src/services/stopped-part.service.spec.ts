import { type IStatusMailOutcome, StatusConfigPart, StatusMailVerdict } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { tellWords } from '../browser/tell-words.js';
import { homeWords } from '../constants/home-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { ServerJob } from '../enums/server-job.enum.js';
import type { ServerPart } from '../interfaces/i-server-part.js';
import {
  accepted,
  DeliveryWorld,
  FakeTeamAlerter,
} from '../test-support/delivery-world.spec-support.js';
import { readMain, SubscriberScreens } from '../test-support/subscriber-screens.spec-support.js';
import type { DeliverySenderService } from './delivery-sender.service.js';
import { StoppedPartService } from './stopped-part.service.js';
import { TeamAlertService } from './team-alert.service.js';

/** What Home says of a part goes by the part, and not by whether a message to the team got through (F50, the proof of M25). */

const minuteMs = 60_000;
const refusal: IStatusMailOutcome = { verdict: StatusMailVerdict.pause, reason: '421 go away' };
const { backup, monitorHistory, publishing } = StatusConfigPart;
const itStopped = homeWords.parts.stopped;

let screens: SubscriberScreens;
let queue: DeliveryWorld;

/** @returns what a person reads on Home. */
async function readHome(): Promise<string> {
  return readMain(await (await screens.openAs(MemberRole.owner)).open('/'));
}

/** @returns the first word of each message that the team got. */
function listTold(team = queue.team): string[] {
  return team.alerts.map(({ title }) => title.split(':')[0] ?? '');
}

/** Builds what tells the team, on the channel of a test. */
function buildAlerts(team: FakeTeamAlerter): TeamAlertService {
  const { clock, server } = screens.world.access;
  const memory = new StoppedPartService(server.store, clock);
  return new TeamAlertService([team], memory, null, () => undefined);
}

/** Does what the loop of a server does each second, some time later. */
async function workAfter(durationMs: number, sender: DeliverySenderService): Promise<boolean> {
  screens.world.access.clock.advance(durationMs);
  const hasWork = await sender.hasWork();
  if (hasWork) await sender.run();
  return hasWork;
}

beforeEach(async () => {
  screens = await SubscriberScreens.open();
  queue = new DeliveryWorld(screens.world.access);
});

afterEach(async () => {
  await screens.close();
});

describe('Home, when no message to the team gets through (F50, task 1799)', () => {
  /** Has a mail refused, and then taken a minute later. */
  async function refuseAndTake(sender: DeliverySenderService): Promise<void> {
    queue.provider.answerWith(refusal);
    await screens.world.signUp('ada@example.com');
    await workAfter(0, sender);
    expect(await readHome()).toContain(tellWords.trouble.paused);
    queue.team.isReachable = false;
    queue.provider.answerWith(accepted);
    await workAfter(minuteMs, sender);
    expect(await queue.read("SELECT 1 FROM delivery WHERE state = 'waiting'")).toEqual([]);
  }

  it('says no more that emails wait once they went out, although nobody heard that they did not', async () => {
    queue.team.isReachable = false;
    await refuseAndTake(queue.buildSender());
    expect(await readHome()).not.toContain(tellWords.trouble.paused);
  });

  it('says so too when the team heard of it, and tells the team of the end as soon as it can', async () => {
    const sender = queue.buildSender();
    await refuseAndTake(sender);
    expect(await readHome()).not.toContain(tellWords.trouble.paused);

    // No email comes up, so only a look by itself tells the team.
    queue.team.isReachable = true;
    for (let minute = 0; minute < 5; minute += 1) await workAfter(minuteMs, sender);
    expect(listTold()).toEqual(['Look at this', 'Over']);
    expect(await workAfter(minuteMs, sender)).toBe(false);
  });

  it('says no more that emails wait when the server died right after they went out', async () => {
    await queue.run(
      "INSERT INTO stoppedPart (part, stoppedAt, isTold) VALUES ('email: emails to subscribers', 1, 1)",
    );
    expect(await readHome()).toContain(tellWords.trouble.paused);
    const sender = queue.buildSender();
    await workAfter(0, sender);
    await workAfter(minuteMs, sender);
    expect(await readHome()).not.toContain(tellWords.trouble.paused);
  });

  it.each<ServerPart>([
    ...[backup, monitorHistory, StatusConfigPart.emailAlerts],
    ...[ServerJob.clock, ServerJob.linkedPages, ServerJob.linkedPageTrouble],
    ...[ServerJob.conflictTrouble, ServerJob.retention, ServerJob.importQuestions],
  ])('says no more that %s does not work once it does', async (part) => {
    const team = new FakeTeamAlerter();
    const alerts = buildAlerts(team);
    for (const isReachable of [false, true]) {
      team.isReachable = isReachable;
      await alerts.tellStopped(part, 'It is full.');
      expect(await readHome()).toContain(itStopped);
      team.isReachable = false;
      await alerts.tellBack(part);
      // The channel has just failed, so it is itself a part that does not work.
      await queue.run("DELETE FROM stoppedPart WHERE part = 'slackAlerts' AND isTold = 0");
      expect(await readHome()).not.toContain(itStopped);
    }
  });
});

describe('StoppedPartService (F50, task 1755)', () => {
  let team: FakeTeamAlerter;
  let alerts: TeamAlertService;

  /** Holds back what is sent from now on, until the returned function is called. */
  function holdMessages(): () => void {
    let release = (): void => undefined;
    team.arrival = new Promise((resolve) => (release = resolve));
    return () => {
      team.arrival = Promise.resolve();
      release();
    };
  }

  beforeEach(() => {
    team = new FakeTeamAlerter();
    alerts = buildAlerts(team);
  });

  it('tells that a part is back when the message of its stop arrived only after that', async () => {
    const letGo = holdMessages();
    const telling = alerts.tellStopped(publishing, 'It is full.');
    await expect.poll(() => listTold(team)).toEqual(['Not working']);
    await alerts.tellBack(publishing);
    letGo();
    await telling;
    await alerts.tellBack(publishing);
    await alerts.tellBack(publishing);
    expect(listTold(team)).toEqual(['Not working', 'Working again']);
  });

  it('tells of a new stop that came while the end of the last one was being told', async () => {
    await alerts.tellStopped(backup, 'It is full.');
    const letGo = holdMessages();
    const telling = alerts.tellBack(backup);
    await expect.poll(() => listTold(team)).toHaveLength(2);
    await alerts.tellStopped(backup, 'It is full again.');
    letGo();
    await telling;
    expect(await readHome()).toContain(itStopped);
    await alerts.tellStopped(backup, 'It is full again.');
    expect(listTold(team)).toEqual(['Not working', 'Working again', 'Not working']);
  });

  it('says nothing of an end that nobody heard of when the part has stopped again, and shows since when', async () => {
    await alerts.tellStopped(backup, 'It is full.');
    team.isReachable = false;
    await alerts.tellBack(backup);
    screens.world.access.clock.advance(5 * minuteMs);
    team.isReachable = true;
    await alerts.tellStopped(backup, 'It is full again.');
    expect(listTold(team)).toEqual(['Not working']);
    expect(await queue.read("SELECT stoppedAt FROM stoppedPart WHERE part = 'backup'")).toEqual([
      { stoppedAt: screens.world.access.clock.now().getTime() },
    ]);
  });
});
