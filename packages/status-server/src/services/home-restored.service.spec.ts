import {
  createStatusModule,
  IncidentState,
  type IRestoreFindings,
  type IStatusStatement,
  RestoredGateService,
} from '@stainlex/status';
import { SettableGate } from '@stainlex/status/test-support/status-clock-fixture';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import { adminOrigin, type ITestServer } from '../test-support/admin-access.spec-support.js';
import { hourMs, planDowntime } from '../test-support/downtime-screens.spec-support.js';
import { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';
import { RestoreMarkService } from './restore-mark.service.js';

const nothingFound: IRestoreFindings = {
  ...{ incidents: [], groups: [], components: [], linkedPages: [] },
  ...{ unknownPageCount: 0, ownChanges: [], silentDowntimes: [], lostRecords: [] },
};

let screens: IncidentScreens;
let marks: RestoreMarkService;
let findings: IRestoreFindings | null;
let send: ITestServer['send'];

/** Says that the page was caught up with the public one, as the publishing part does. */
async function noteCaughtUp(): Promise<void> {
  await screens.access.server.store.outsideWrites.write([
    { sql: 'UPDATE publication SET takenInAt = 1', values: [] },
  ]);
}

/** Opens Home as a person of a role who has just signed in. */
async function openHome(role: string): Promise<readonly [string, string]> {
  const cookie = await screens.access.signIn(role);
  const html = await (await send({ path: '/', cookie })).text();
  return [html.slice(html.indexOf('<main')), cookie];
}

/** Presses the button of the panel. */
function press(html: string, cookie: string): Promise<Response> {
  const read = (name: string): string =>
    new RegExp(`name="${name}" value="([^"]*)"`).exec(html)?.[1] ?? '';
  const names = ['formToken', 'changeId', 'seenRevision'];
  const form = Object.fromEntries(names.map((name) => [name, read(name)]));
  return send({ method: 'POST', path: '/', cookie, form });
}

beforeEach(async () => {
  screens = await IncidentScreens.open();
  const { access } = screens;
  const { store } = access.server;
  marks = new RestoreMarkService(store, access.clock, access.parts.random);
  findings = nothingFound;
  send = await access.openAdmin({
    adminUrl: adminOrigin,
    restoreCatchUp: {
      readFindings: () =>
        findings === null ? Promise.reject(new Error('down')) : Promise.resolve(findings),
    },
  });
});

afterEach(async () => {
  await screens.close();
});

describe('HomeRestoredService (F50, task 1769)', () => {
  it('keeps the clock and mail off until an owner has looked', async () => {
    const { access, content } = screens;
    const { store } = access.server;
    const scheduledFor = access.clock.now().getTime() + hourMs;
    await planDowntime(screens, { scheduledFor, scheduledUntil: scheduledFor + hourMs });
    await marks.markRestored('page');
    await noteCaughtUp();
    access.clock.advance(hourMs + 60_000);

    // The queue of email asks this gate too, before it sends anything to a subscriber.
    const gate = new RestoredGateService(store.reader, new SettableGate());
    const { timeSteps } = createStatusModule(access.parts).createClockServices(store, gate);
    const readStates = async (): Promise<string[]> => {
      const query = {
        states: [IncidentState.scheduled, IncidentState.inProgress],
        limit: 9,
        isLatestFirst: false,
      };
      return (await content.downtimes.list('page', query)).map(({ state }) => state);
    };
    await timeSteps.takeDueSteps('page');
    await expect(gate.isCaughtUp('page')).resolves.toBe(false);
    expect(await readStates()).toEqual([IncidentState.scheduled]);

    const [html, cookie] = await openHome(MemberRole.owner);
    expect(readWords(html)).toContain('This page was restored from a backup');
    const answer = await press(html, cookie);
    expect([answer.status, answer.headers.get('Location')]).toEqual([303, '/']);

    await expect(gate.isCaughtUp('page')).resolves.toBe(true);
    await timeSteps.takeDueSteps('page');
    expect(await readStates()).toEqual([IncidentState.inProgress]);
    expect((await openHome(MemberRole.owner))[0]).not.toContain('restored from a backup');
    const log = readWords(await (await send({ path: '/log', cookie })).text());
    expect(log).toContain('restored the page from a backup');
    expect(log).toContain('looked at the restored page, and let it go on');
  });

  it('lets nobody but an owner see the panel or press its button', async () => {
    const [html] = await openHome(MemberRole.owner);
    const editorCookie = await screens.access.signIn(MemberRole.editor);
    await marks.markRestored('page');
    await noteCaughtUp();

    await expect(screens.access.signIn(MemberRole.editor)).rejects.toThrow('403');
    expect((await press(html, editorCookie)).status).toBe(401);
    await expect(marks.readMark('page')).resolves.not.toBeNull();
  });

  it('has no button before the public page was read, and does nothing for a press then', async () => {
    await marks.markRestored('page');
    const [early] = await openHome(MemberRole.owner);
    expect(readWords(early)).toContain('The public page has not been read yet.');
    expect(early).not.toContain('I have looked');

    await noteCaughtUp();
    const [html, cookie] = await openHome(MemberRole.owner);
    await screens.access.server.store.outsideWrites.write([
      { sql: 'UPDATE publication SET takenInAt = NULL', values: [] },
    ]);
    await press(html, cookie);
    await expect(marks.readMark('page')).resolves.toMatchObject({ isCaughtUp: false });

    await noteCaughtUp();
    findings = null;
    expect((await openHome(MemberRole.owner))[0]).not.toContain('I have looked');
  });

  it('says which planned downtime came back with its messages off (task 1805)', async () => {
    await marks.markRestored('page');
    await noteCaughtUp();
    const sentence =
      'Planned downtime that came back from the public page has its emails switched off';
    expect(readWords((await openHome(MemberRole.owner))[0])).not.toContain(sentence);

    findings = { ...nothingFound, silentDowntimes: [{ id: 'router', name: 'Router change' }] };

    const [html] = await openHome(MemberRole.owner);
    expect(readWords(html)).toContain(sentence);
    expect(html).toContain('<a class="row-title" href="/downtime/router">Router change</a>');
  });

  it('names the components whose outages could not all be taken back', async () => {
    await marks.markRestored('page');
    await noteCaughtUp();
    const sentence = 'Outages of these components since the backup may be missing or too long';
    expect(readWords((await openHome(MemberRole.owner))[0])).not.toContain(sentence);

    findings = { ...nothingFound, lostRecords: [{ id: 'sandbox', name: 'Sandbox' }] };

    const [html] = await openHome(MemberRole.owner);
    expect(readWords(html)).toContain(sentence);
    expect(html).toContain('<a class="row-title" href="/components/sandbox">Sandbox</a>');
  });

  it('lists what the public page no longer shows, each with its screen', async () => {
    await marks.markRestored('page');
    await noteCaughtUp();
    findings = {
      silentDowntimes: [],
      lostRecords: [],
      incidents: [
        { id: 'incident0001', name: 'Card <payments>', isDowntime: false },
        { id: 'downtime0001', name: 'Upgrade', isDowntime: true },
      ],
      groups: [{ id: 'groupoftwo01', name: 'Front' }],
      components: [{ id: 'component001', name: 'Reports' }],
      linkedPages: [{ id: 'vendor000001', name: 'Vendor' }],
      unknownPageCount: 3,
      ownChanges: [
        { id: 'one', texts: ['Written <here>'] },
        { id: 'two', texts: [] },
      ],
    };

    const [html] = await openHome(MemberRole.owner);

    expect(html).toContain('href="/incidents/incident0001">Card &lt;payments&gt;</a>');
    expect(html).toContain('href="/downtime/downtime0001">Upgrade</a>');
    expect(html).toContain('href="/components/component001">Reports</a>');
    expect(html).toContain('href="/components">Front</a>');
    expect(html).toContain('href="/status-hub/vendor000001">Vendor</a>');
    expect(readWords(html)).toContain('nothing of 3 older pages');
    expect(readWords(html)).toContain('2 changes were made here');
    expect(html).toContain('“Written &lt;here&gt;”');
    expect(html).toContain('href="/log">Open the change log</a>');
  });

  it('shows the people and the keys as the backup has them, each with the way to end it', async () => {
    const { database } = screens.access.server;
    const nowMs = screens.access.clock.now().getTime();
    const addKey = (id: string, revokedAt: number | null): IStatusStatement => ({
      sql: `INSERT INTO apiToken (id, name, tokenHash, scope, createdBy, createdAt, expiresAt, revokedAt)
        VALUES (?1, ?2, ?1, 'write', 'editor', ?3, ?4, ?5)`,
      values: [id, `Script <${id}>`, nowMs, nowMs + hourMs, revokedAt],
    });
    await database.writeBatch([
      addKey('alive', null),
      addKey('ended', 1),
      { sql: "UPDATE member SET disabledAt = 1 WHERE id = 'viewer'", values: [] },
    ]);
    await marks.markRestored('page');

    const [html] = await openHome(MemberRole.owner);

    // They are there before the public page was read, too: that is when a key has to go.
    expect(html).toContain('href="/people?person=editor">The editor</a>');
    expect(html).toContain('href="/people?person=owner">The owner</a>');
    expect(html).not.toContain('The viewer');
    expect(html).toContain('href="/people#key-alive">Script &lt;alive&gt;</a>');
    expect(html).not.toContain('Script &lt;ended&gt;');
    const words = readWords(html);
    expect(words).toContain('no API key works, and only owners can sign in');
    expect(words).toContain('Write. Made by The editor');
  });

  it('leads to the change log when the page was restored again before an owner had looked', async () => {
    const { clock } = screens.access;
    await marks.markRestored('page');
    await noteCaughtUp();
    expect((await openHome(MemberRole.owner))[0]).not.toContain('href="/log">Open');
    clock.advance(hourMs);
    await marks.markRestored('page');
    await noteCaughtUp();
    const [html, cookie] = await openHome(MemberRole.owner);
    expect(readWords(html)).toContain('It was restored before that too');
    expect(html).toContain('href="/log">Open the change log</a>');
    await press(html, cookie);
    clock.advance(hourMs);
    await marks.markRestored('page');
    await noteCaughtUp();
    expect(readWords((await openHome(MemberRole.owner))[0])).not.toContain('restored before that');
  });

  it('says what is known of the people who left after the backup', async () => {
    await marks.markRestored('page');
    expect(readWords((await openHome(MemberRole.owner))[0])).toContain(
      'nobody can tell who left the emails after the backup',
    );
    send = await screens.access.openAdmin({ adminUrl: adminOrigin, hasBackups: true });
    expect(readWords((await openHome(MemberRole.owner))[0])).toContain(
      'After your press it is read once more, and no email goes out before that.',
    );
  });

  it('says nothing about a page that was not restored', async () => {
    expect((await openHome(MemberRole.owner))[0]).not.toContain('restored from a backup');
  });
});
