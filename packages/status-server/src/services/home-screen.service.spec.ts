import { ComponentStatus, IncidentState, StatusConfigPart } from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { emergencyValidators } from '@stainlex/status/test-support/emergency-page';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { signInLinkRules } from '../constants/sign-in-link-rules.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import {
  findComponentId,
  hourMs,
  planDowntime,
} from '../test-support/downtime-screens.spec-support.js';
import { FakeGuardedFetch } from '../test-support/fake-guarded-fetch.spec-support.js';
import { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import { FakeHttpRequester } from '../test-support/tick-world.spec-support.js';

/** What the public store answers in these tests, with the address no viewer may see. */
const refusal = 'The store s3://larkmoor-page refused to write index.html: 403.';

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

/** Opens Home and gives what a person reads there, without the menu. */
async function readHome(role: string = MemberRole.editor, path = '/'): Promise<string> {
  const html = await screens.open(path, role);
  return readWords(html.slice(html.indexOf('<main')));
}

/** Writes what the tick notes about publishing. */
async function notePublishing(
  failingSince: number | null,
  lastError: string | null,
): Promise<void> {
  await screens.access.server.store.outsideWrites.write([
    {
      sql: `INSERT INTO publication (pageId, publisherId, publishedRevision, publishedAt, failingSince, lastError)
  VALUES ('page', 'publisher', 1, ?1, ?2, ?3)
  ON CONFLICT (pageId) DO UPDATE SET failingSince = ?2, lastError = ?3`,
      values: [Date.parse('2026-12-29T14:10:00Z'), failingSince, lastError],
    },
  ]);
}

/** Notes that somebody signed in with a link of the host, before there was a page when its id is empty. */
async function noteLinkUse(pageId: string): Promise<void> {
  const { change } = screens.asMember('owner');
  await screens.access.server.store.outsideWrites.writeLogged(
    {
      ...change,
      ...{ pageId, action: signInLinkRules.useAction, writtenTexts: [] },
      target: { kind: 'member' as never, id: 'owner' },
    },
    [],
  );
}

describe('HomeScreenService (F50, task 1768)', () => {
  it('shows the page as healthy when nothing waits', async () => {
    const quiet = await readHome();
    expect(quiet).toContain('Wrong now Nothing is wrong');
    expect(quiet).toContain('Waiting for you Nothing is waiting.');
    expect(quiet).toContain('Planned Nothing is planned.');

    await planDowntime(screens);
    const planned = await readHome();
    expect(planned).toContain('Nothing is wrong');
    expect(planned).toContain('Database upgrade Sun 10 Jan, 22:00 to 23:00. Payments API.');
  });

  it('shows not published yet while the store refuses', async () => {
    await notePublishing(Date.parse('2026-12-29T14:11:00Z'), refusal);

    const failing = await readHome();
    expect(failing).toContain('Not published yet');
    expect(failing).toContain('Publishing has failed since 14:11.');
    expect(failing).toContain('Readers still see the page of 14:10.');
    expect(failing).not.toContain('Nothing is wrong');

    await notePublishing(null, null);
    const back = await readHome();
    expect(back).not.toContain('Not published yet');
    expect(back).toContain('Nothing is wrong');
    expect(back).toContain('Page published 14:10');
  });

  it('says on every screen with a form that nothing is published while the database is an old copy', async () => {
    const paths = ['/', '/incidents/new', '/downtime/new', '/components', '/settings', '/log'];
    const says =
      'What you save now is not published. The public page holds changes that are not here';
    for (const path of paths) {
      expect(await readHome(MemberRole.owner, path), path).not.toContain(says);
    }
    await notePublishing(Date.parse('2026-12-29T14:11:00Z'), refusal);
    await screens.access.server.store.outsideWrites.write([
      { sql: 'UPDATE publication SET behindSince = 1', values: [] },
    ]);
    for (const path of paths) {
      expect(await readHome(MemberRole.owner, path), path).toContain(says);
    }
  });

  it('has one line for the files in emergency/ that are not from stainlex', async () => {
    await notePublishing(null, null);
    expect(await readHome()).not.toContain('not from stainlex');
    await screens.access.server.store.outsideWrites.write([
      { sql: 'UPDATE publication SET strayFileCount = 2', values: [] },
    ]);
    expect(await readHome()).toContain(
      'Files that are not from stainlex There are 2 in the folder emergency/ of the public store. They were left alone.',
    );
  });

  it('keeps the public store and the log apart for a viewer', async () => {
    await notePublishing(Date.parse('2026-12-29T14:11:00Z'), refusal);

    for (const role of [MemberRole.viewer, MemberRole.editor]) {
      const words = await readHome(role);
      expect(words).toContain('Not published yet');
      expect(words).not.toContain('larkmoor-page');
      expect(await screens.open('/log', role)).not.toContain('larkmoor-page');
    }
    expect(await readHome(MemberRole.owner)).toContain(refusal);
  });

  it('has the test email on the checklist until one has passed, once readers can sign up', async () => {
    const step = 'Send a test email Status updates by email stay off until it has passed once.';
    expect(await readHome(MemberRole.owner)).not.toContain('test email');

    const other = await IncidentScreens.open({
      email: { smtpUrl: 'smtps://smtp.example.com', from: 'status@example.com', perSecond: 10 },
      subscriberUrl: 'https://status-mail.example.net',
    });
    try {
      expect(readWords(await other.open('/', MemberRole.owner))).toContain(step);
      expect(await other.open('/', MemberRole.editor)).not.toContain('test email');
      await other.access.server.store.outsideWrites.write([
        {
          sql: `INSERT INTO mailTest (channel, passedSender, passedAt)
  VALUES ('email', 'status@example.com smtp.example.com', 1)`,
          values: [],
        },
      ]);
      expect(readWords(await other.open('/', MemberRole.owner))).not.toContain(step);
    } finally {
      await other.close();
    }
  });

  it('has the two buttons one press away, and offers a viewer neither', async () => {
    const html = await screens.open('/');
    expect(html).toContain('<a class="button" href="/incidents/new">Report a problem</a>');
    expect(html).toContain(
      '<a class="button button-secondary" href="/downtime/new">Add downtime</a>',
    );

    const viewerHtml = await screens.open('/', MemberRole.viewer);
    expect(viewerHtml).not.toContain('/incidents/new');
    expect(viewerHtml).not.toContain('/downtime/new');
    expect(viewerHtml).not.toContain('Finish setting up');
  });

  it('shows an open incident, and a component that is set by hand', async () => {
    const id = await findComponentId(screens, 'Webhooks');
    await screens.content.components.change(screens.asMember('owner'), id, {
      ownStatus: ComponentStatus.degradedPerformance,
    });
    await screens.openIncident();
    screens.wait(12);

    const words = await readHome();
    expect(words).toContain('Some card payments are failing Open for 12 minutes .');
    expect(words).toContain('Webhooks Set by hand.');
    expect(words).toContain('Degraded performance');
    expect(words).not.toContain('Nothing is wrong');
  });

  it('says once that a component is not well when an open incident says it too', async () => {
    const id = await findComponentId(screens, 'Webhooks');
    await screens.content.components.change(screens.asMember('owner'), id, {
      ownStatus: ComponentStatus.majorOutage,
    });
    await screens.openIncident({ components: [{ id, status: ComponentStatus.majorOutage }] });

    expect(await readHome()).not.toContain('Set by hand');
  });

  it('publishes a draft from Home with one press, and lists the ones after it', async () => {
    await screens.openDraft({ name: 'Problem with Webhooks' });
    screens.wait(1);
    const address = await screens.openDraft();
    const html = await screens.open('/');
    const words = readWords(html);
    expect(words).toContain('A draft from the monitor');
    expect(words).toContain('Problem with Webhooks Failing since 14:12.');
    expect(words).not.toContain('Nothing is wrong');

    const answer = await screens.submit(html, 'value="publish"', { action: 'publish' });

    expect(answer.headers.get('Location')).toBe(`${address}?done=published`);
    const { state } = await screens.read(address);
    expect(state).toBe(IncidentState.investigating);
  });

  it('tells a viewer of a draft without the buttons', async () => {
    await screens.openDraft();
    const html = await screens.open('/', MemberRole.viewer);
    expect(readWords(html)).toContain('Waiting for an editor Problem with Payments API');
    expect(html).not.toContain('value="publish"');
  });

  it('says what to do when the planned time of downtime has passed, and says it once', async () => {
    const scheduledFor = Date.parse('2026-12-29T14:00:00Z');
    const window = { scheduledFor, scheduledUntil: scheduledFor + hourMs };
    await planDowntime(screens, { ...window, isStartAutomatic: false });

    const editor = await readHome();
    expect(editor).toContain('The planned start has passed. Press "Start now"');
    expect(editor).toContain('Planned Nothing else is planned.');
    expect(editor.match(/Database upgrade/g)).toHaveLength(1);
    expect(await readHome(MemberRole.viewer)).not.toContain('Press "Start now"');
  });

  it('waits for nobody when the clock starts downtime in a minute', async () => {
    const scheduledFor = Date.parse('2026-12-29T14:12:00Z');
    await planDowntime(screens, { scheduledFor, scheduledUntil: scheduledFor + hourMs });

    const words = await readHome();

    expect(words).toContain('Waiting for you Nothing is waiting.');
    expect(words).toMatch(/Planned Database upgrade Tue 29 Dec, 14:12 to 15:12/);
  });

  it('names downtime whose start waits for the catch-up', async () => {
    await screens.close();
    screens = await IncidentScreens.open({
      catchUpGate: { isCaughtUp: () => Promise.resolve(false) },
    });
    const scheduledFor = Date.parse('2026-12-29T14:12:00Z');
    await planDowntime(screens, { scheduledFor, scheduledUntil: scheduledFor + hourMs });

    expect(await readHome()).toMatch(/Waiting for you Database upgrade The start is waiting\./);
  });

  it('shows downtime that is running before what is planned', async () => {
    const scheduledFor = Date.parse('2026-12-29T14:00:00Z');
    const window = { scheduledFor, scheduledUntil: scheduledFor + hourMs };
    await planDowntime(screens, { name: 'Later work' });
    await planDowntime(screens, { ...window, state: IncidentState.inProgress });

    const words = await readHome();
    expect(words).toMatch(/Database upgrade Planned to end 15:00\. .* In progress .*Later work/);
    expect(words).toContain('Nothing is wrong');
  });

  it('writes every time in the zone of the person', async () => {
    screens.zoneCookie = 'Asia/Kolkata';
    await planDowntime(screens);
    const words = await readHome();
    expect(words).toContain('Times are your time (Kolkata).');
    expect(words).toContain('Mon 11 Jan, 03:30 to 04:30');
  });

  it('tells owners that a sign-in link of the host was used, for a week', async () => {
    await noteLinkUse('');
    expect(await readHome(MemberRole.owner)).toContain('The owner 29 Dec, 14:12');
    expect(await readHome()).not.toContain('link from the server');

    screens.wait(8 * 24 * 60);
    const send = await screens.access.openAdmin();
    const cookie = await screens.access.signIn(MemberRole.owner);
    const home = await (await send({ path: '/', cookie })).text();
    expect(readWords(home)).not.toContain('link from the server');
    const log = await (await send({ path: '/log', cookie })).text();
    expect(readWords(log)).toContain('The owner signed in with a link from the server');
  });

  it('says which part of the server does not work or is switched off', async () => {
    await screens.access.server.store.outsideWrites.write([
      {
        sql: `INSERT INTO stoppedPart (part, stoppedAt) VALUES ('slackAlerts', ?1), ('publishing', ?1), ('clock', ?1),
          ('monitorHistory: the feed in /monitor', ?1)`,
        values: [Date.parse('2026-12-29T03:12:00Z')],
      },
    ]);
    const send = await screens.access.openAdmin({ offParts: [StatusConfigPart.googleSignIn] });
    const cookie = await screens.access.signIn(MemberRole.editor);
    const words = readWords(await (await send({ path: '/', cookie })).text());
    expect(words).toContain('Team alerts by Slack It has not worked since 03:12. Tell an owner.');
    expect(words).toContain('Reading the monitor: the feed in /monitor It has not worked');
    expect(words).toContain('Starting and ending downtime It has not worked');
    expect(words).toContain('Sign-in with Google');
    expect(words).not.toContain('Publishing');
  });

  it('says when the last backup was made, once there is a store for them', async () => {
    const { access } = screens;
    expect(await readHome()).not.toContain('Backup made');

    const { store, database } = access.server;
    const serverModule = access.buildServerModule();
    const handler = await serverModule.createAdminHandler({
      ...{
        store,
        publishTarget: access.publishTarget,
        httpRequester: new FakeHttpRequester(),
        guardedFetch: new FakeGuardedFetch(),
      },
      adminUrl: 'https://admin.example.com',
      ...{ publicUrl: null, generator: '0.0.0-test', trustedProxies: 0, hasBackups: true },
      catchUpGate: { isCaughtUp: () => Promise.resolve(true) },
      reportFailure: () => undefined,
    });
    const cookie = await access.signIn(MemberRole.viewer);
    const readSystem = async (): Promise<string> => {
      const request = new Request('https://admin.example.com/', { headers: { Cookie: cookie } });
      return readWords(await (await handler.handle(request, '192.0.2.1')).text());
    };
    expect(await readSystem()).toContain('Backup made Not yet');

    const httpRequester = new FakeHttpRequester();
    const shared = { store, httpRequester, reportFailure: (): void => undefined };
    const loop = serverModule.createTickLoop({
      ...shared,
      ...{ target: new InMemoryPublishTarget(), feedStores: [], generator: '9.9.9' },
      guardedFetch: new FakeGuardedFetch(),
      publicUrl: 'https://status.example.com',
      restoreCatchUp: { prepare: () => Promise.resolve(true), drainReports: () => [] },
      isEmergencyFile: emergencyValidators.emergencyFile,
      backups: { files: new InMemoryPublishTarget(), useCopy: (use) => database.useCopy(use) },
      catchUpGate: { isCaughtUp: () => Promise.resolve(true) },
      alerts: serverModule.createTeamAlertService({ ...shared, config: {}, mailer: null }),
    });
    loop.start();
    await loop.stop();
    expect(await readSystem()).toContain('Backup made 14:12');
  });

  it('keeps the checklist until it is done, and shows it to owners only', async () => {
    const words = await readHome(MemberRole.owner);
    expect(words).toContain('Finish setting up 3 of 3 left');
    expect(words).toContain(
      'Set up backups There is no copy of your drafts, people and subscribers.',
    );
    expect(words).toContain('Add one more owner');

    await screens.access.server.store.outsideWrites.write([
      { sql: "UPDATE member SET role = 'owner' WHERE id = 'viewer'", values: [] },
    ]);
    const send = await screens.access.openAdmin({ hasTeamAlerts: true, hasBackups: true });
    const cookie = await screens.access.signIn(MemberRole.owner);
    const done = readWords(await (await send({ path: '/', cookie })).text());
    expect(done).not.toContain('Finish setting up');
  });
});
