import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NodeHttpRequester } from '@stainlex/monitor';
import { LoopbackOnlyHttpRequester } from '@stainlex/monitor/test-support';
import {
  createStatusModule,
  type IStatusMail,
  type IStatusMailOutcome,
  SchemaStepService,
  StatusConfigPart,
  StatusMailVerdict,
} from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NodeSqliteStatusDatabase } from '../../../status-runners/src/services/node-sqlite.status-database.js';
import { createStatusServerModule } from '../status-server.module.js';
import type { TeamAlertService } from './team-alert.service.js';
import { WebCryptoSecretSource } from './web-crypto.secret-source.js';

const adminUrl = 'https://admin.example.com/';
const team = ['anna@example.com', 'ben@example.com'];
const accepted: IStatusMailOutcome = { verdict: StatusMailVerdict.accepted, reason: null };
const refused: IStatusMailOutcome = { verdict: StatusMailVerdict.tryLater, reason: '421 busy' };
const alert = { title: 'A draft waits', text: 'Payments fail.', link: `${adminUrl}drafts/1` };

/** The minutes after which a claim that was not confirmed has run out. */
const claimMinutes = 3;

/** The time of every server. */
let nowMs: number;
let folder: string;
let slackServer: Server;
/** What Slack answers; every other status than 200 is a refusal. */
let slackStatus: number;
/** The texts Slack was sent, refused ones included. */
let slackTexts: string[];
/** The emails that were sent, refused ones included. */
let mails: IStatusMail[];
let mailOutcome: (mail: IStatusMail) => IStatusMailOutcome;
let logLines: string[];
const databases: NodeSqliteStatusDatabase[] = [];

const clock = { now: (): Date => new Date(nowMs) };
const random = { nextFloat: (): number => 0.5 };

/** Lets time pass. */
function advanceMinutes(minutes: number): void {
  nowMs += minutes * 60_000;
}

/** Starts a server on the test's database file: a second one, or the same one after a restart. */
async function startServer(channels: 'both' | 'slack' = 'both'): Promise<TeamAlertService> {
  const database = await NodeSqliteStatusDatabase.open(join(folder, 'status.sqlite'), 'create');
  databases.push(database);
  await new SchemaStepService(database, clock).applyPendingSteps();
  const statusModule = createStatusModule({ clock, random });
  const { port } = slackServer.address() as AddressInfo;
  const secretSource = new WebCryptoSecretSource();
  return createStatusServerModule({
    statusModule,
    clock,
    random,
    secretSource,
  }).createTeamAlertService({
    store: statusModule.createStore(database),
    config: {
      adminUrl,
      teamAlerts: {
        slackWebhook: `http://127.0.0.1:${String(port)}/services/T0/sentinel`,
        ...(channels === 'both' ? { email: team } : {}),
      },
    },
    httpRequester: new LoopbackOnlyHttpRequester(new NodeHttpRequester({ nowMs: () => 0 })),
    mailer: {
      send: (mail) => {
        mails.push(mail);
        return Promise.resolve(mailOutcome(mail));
      },
    },
    reportFailure: (line) => logLines.push(line),
  });
}

/** Takes what was sent since the last call, as the first lines Slack got and the subjects of the first person's mail. */
function takeTitles(): { slack: string[]; email: string[] } {
  const email = mails.splice(0).filter(({ to }) => to === team[0]);
  return {
    slack: slackTexts.splice(0).map((text) => text.split('\n')[0] ?? ''),
    email: email.map(({ subject }) => subject),
  };
}

beforeEach(async () => {
  nowMs = Date.UTC(2026, 11, 29, 3, 12);
  folder = await mkdtemp(join(tmpdir(), 'team-alert-'));
  slackStatus = 200;
  slackTexts = [];
  mails = [];
  logLines = [];
  mailOutcome = (): IStatusMailOutcome => accepted;
  slackServer = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString()) as { text: string };
      slackTexts.push(body.text);
      response.writeHead(slackStatus).end('ok');
    });
  });
  await new Promise<void>((resolve) => slackServer.listen(0, '127.0.0.1', resolve));
});

afterEach(async () => {
  databases.splice(0).forEach((database) => {
    database.close();
  });
  slackServer.closeAllConnections();
  await new Promise((resolve) => slackServer.close(resolve));
  await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe('TeamAlertService (F50, task 1755)', () => {
  it('still sends the email when Slack is down', async () => {
    const teamAlerts = await startServer();
    slackStatus = 500;

    expect(await teamAlerts.tell(alert)).toBe(true);

    expect(mails.slice(0, 2).map(({ to }) => to)).toEqual(team);
    expect(logLines).toEqual([
      'Status/AlertFailed: the team could not be told by slack: Slack answered HTTP 500',
    ]);
    // The email also says, once, that Slack does not work; and that it does, when it does.
    expect(takeTitles().email).toEqual([
      'Status page: A draft waits',
      'Status page: Not working: team alerts by Slack',
    ]);
    await teamAlerts.tell(alert);
    expect(takeTitles().email).toEqual(['Status page: A draft waits']);
    slackStatus = 200;
    await teamAlerts.tell(alert);
    expect(takeTitles().email).toEqual([
      'Status page: A draft waits',
      'Status page: Working again: team alerts by Slack',
    ]);
  });

  it('still posts to Slack when nobody takes the email', async () => {
    const teamAlerts = await startServer();
    mailOutcome = (): IStatusMailOutcome => refused;

    expect(await teamAlerts.tell(alert)).toBe(true);

    expect(takeTitles().slack).toEqual([
      'Status page: A draft waits',
      'Status page: Not working: team alerts by email',
    ]);
    expect(logLines).toEqual([
      'Status/AlertFailed: the team could not be told by email: 2 of 2 people were not told: 421 busy',
    ]);
  });

  it('logs one person who was left out, and does not call that a stop', async () => {
    const teamAlerts = await startServer();
    mailOutcome = ({ to }): IStatusMailOutcome => (to === team[1] ? refused : accepted);

    await teamAlerts.tell(alert);

    expect(takeTitles().slack).toEqual(['Status page: A draft waits']);
    expect(logLines).toEqual([expect.stringContaining('1 of 2 people were not told: 421 busy')]);
  });

  it('tells the team once when a part stops and once when it is back', async () => {
    const first = await startServer();
    const stopped = ['Status page: Not working: publishing'];
    const back = ['Status page: Working again: publishing'];

    await first.tellStopped(StatusConfigPart.publishing, 'the store of anna@example.com is full');
    expect(slackTexts).toEqual([
      'Status page: Not working: publishing\nSince 2026-12-29 03:12 UTC.\n' +
        `the store of [address] is full\n<${adminUrl}|Open the admin>`,
    ]);
    expect(takeTitles()).toEqual({ slack: stopped, email: stopped });

    advanceMinutes(30);
    await first.tellStopped(StatusConfigPart.publishing, 'still full');
    const restarted = await startServer();
    await restarted.tellStopped(StatusConfigPart.publishing, 'still full');
    expect(takeTitles()).toEqual({ slack: [], email: [] });

    await restarted.tellBack(StatusConfigPart.publishing);
    expect(slackTexts[0]).toContain(
      'It did not work from 2026-12-29 03:12 UTC to 2026-12-29 03:42 UTC.',
    );
    expect(takeTitles()).toEqual({ slack: back, email: back });
    await (await startServer()).tellBack(StatusConfigPart.publishing);
    expect(takeTitles()).toEqual({ slack: [], email: [] });

    await first.tellStopped(StatusConfigPart.publishing, 'full again');
    expect(takeTitles()).toEqual({ slack: stopped, email: stopped });
  });

  it('tells once with two servers', async () => {
    const servers = [await startServer(), await startServer()];

    await Promise.all(servers.map((s) => s.tellStopped(StatusConfigPart.backup, 'no key')));
    expect(takeTitles().slack).toEqual(['Status page: Not working: backups']);

    await Promise.all(servers.map((server) => server.tellBack(StatusConfigPart.backup)));
    expect(takeTitles().slack).toEqual(['Status page: Working again: backups']);
  });

  it('repeats a stop that no channel took, with the time it began', async () => {
    const teamAlerts = await startServer('slack');
    slackStatus = 500;
    await teamAlerts.tellStopped(StatusConfigPart.publishing, 'full');
    takeTitles();

    slackStatus = 200;
    advanceMinutes(claimMinutes);
    await teamAlerts.tellStopped(StatusConfigPart.publishing, 'full');

    expect(slackTexts).toEqual([expect.stringContaining('Since 2026-12-29 03:12 UTC.')]);
  });

  it('says nothing of a part that came back before anybody heard of it', async () => {
    const teamAlerts = await startServer('slack');
    slackStatus = 500;
    await teamAlerts.tellStopped(StatusConfigPart.publishing, 'full');
    takeTitles();

    slackStatus = 200;
    advanceMinutes(claimMinutes);
    await teamAlerts.tellBack(StatusConfigPart.publishing);
    await teamAlerts.tellBack(StatusConfigPart.publishing);

    expect(takeTitles().slack).toEqual([]);
  });

  it('repeats that a part is back when no channel took it', async () => {
    const teamAlerts = await startServer('slack');
    await teamAlerts.tellStopped(StatusConfigPart.publishing, 'full');
    slackStatus = 500;
    await teamAlerts.tellBack(StatusConfigPart.publishing);
    takeTitles();

    slackStatus = 200;
    advanceMinutes(claimMinutes);
    await teamAlerts.tellBack(StatusConfigPart.publishing);

    expect(takeTitles().slack).toEqual(['Status page: Working again: publishing']);
  });

  it('goes on when the database fails, and says so in the log', async () => {
    const teamAlerts = await startServer();
    databases.splice(0).forEach((database) => {
      database.close();
    });

    await teamAlerts.tellStopped(StatusConfigPart.publishing, 'full');

    expect(await teamAlerts.tell(alert)).toBe(true);
    expect(logLines[0]).toContain('what the team knows of publishing could not be read or kept');
  });

  it('logs what is wrong with a part once, although time passes between two looks at the clock', async () => {
    const teamAlerts = await startServer('slack');
    const now = clock.now;
    clock.now = (): Date => new Date((nowMs += 7));
    const troubles = [{ subject: 'the feed', code: 'Status/FeedQuiet', reason: 'There is none.' }];
    slackStatus = 500;
    try {
      await teamAlerts.tellTroubles(StatusConfigPart.monitorHistory, troubles, []);
      advanceMinutes(claimMinutes);
      await teamAlerts.tellTroubles(StatusConfigPart.monitorHistory, troubles, []);
    } finally {
      clock.now = now;
    }

    const lines = logLines.filter((line) => line.startsWith('Status/FeedQuiet'));
    expect(lines).toEqual(['Status/FeedQuiet: the feed. There is none.']);
  });

  it('names neither the webhook nor a person in the log', async () => {
    const teamAlerts = await startServer();
    slackServer.closeAllConnections();
    await new Promise((resolve) => slackServer.close(resolve));
    mailOutcome = (): IStatusMailOutcome => ({ ...refused, reason: `no ${team[0] ?? ''}` });

    expect(await teamAlerts.tell(alert)).toBe(false);

    expect(logLines.length).toBeGreaterThan(1);
    expect(logLines.join('\n')).not.toMatch(/sentinel|example\.com/);
    expect(logLines.join('\n')).toContain('ECONNREFUSED');
  });
});
