import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportOutcome } from '../enums/import-outcome.enum.js';
import { ImportSubject } from '../enums/import-subject.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { IImportReport, IImportReportLine } from '../interfaces/i-import-report.js';
import type { IStatuspagePage } from '../interfaces/i-statuspage-page.js';
import { createPeople, ImportWorld } from '../test-support/import-world.spec-support.js';
import {
  type IStandInAccount,
  type IStandInAnswer,
  readRecordedAccount,
} from '../test-support/statuspage-stand-in.spec-support.js';

let world: ImportWorld;

beforeEach(async () => {
  world = await ImportWorld.open();
});

afterEach(() => world.close());

/** Reads an account and makes its report. */
async function preview(account?: IStandInAccount): Promise<IImportReport> {
  if (account !== undefined) {
    await world.close();
    world = await ImportWorld.open(account);
  }
  const { importId } = await world.read();
  const report = await world.previews.createReport(importId);
  if (report === null) throw new Error('There is no report.');
  return report;
}

/** @returns the line about something. */
function findLine({ lines }: IImportReport, subject: ImportSubject): IImportReportLine {
  const line = lines.find((one) => one.subject === subject);
  if (line === undefined) throw new Error(`No line about ${subject}.`);
  return line;
}

/** @returns the recorded account with other settings of the page. */
function readAccountWithPage(fields: Partial<IStatuspagePage>): IStandInAccount {
  const account = readRecordedAccount();
  return { ...account, page: { ...account.page, ...fields } };
}

/** The rows of "What is carried" in the move page, with the lines that say what becomes of each. */
const linesByRow: ReadonlyMap<string, readonly ImportSubject[]> = new Map([
  [
    'Page name, headline, description, links, time zone, twelve colours, logo and favicon, mail footer',
    [
      ...[ImportSubject.pageSettings, ImportSubject.linkColour, ImportSubject.otherColours],
      ...[ImportSubject.images, ImportSubject.mailLook],
    ],
  ],
  ['Components and groups: names, order, dates, switches', [ImportSubject.components]],
  ['Automation address of a component', [ImportSubject.automationAddresses]],
  ['Third-party components', [ImportSubject.followedCompanies]],
  [
    'Incidents, updates, impact, metadata, postmortems',
    [
      ...[ImportSubject.incidents, ImportSubject.incidentMetadata, ImportSubject.postmortems],
      ImportSubject.emptyEvents,
    ],
  ],
  ['Maintenance and its switches', [ImportSubject.maintenances]],
  ['Who wrote each update', [ImportSubject.updateAuthors]],
  ['Uptime', [ImportSubject.uptime]],
  ['Status changes made without an incident', [ImportSubject.statusChanges]],
  ['Templates', [ImportSubject.templates, ImportSubject.templateFolders]],
  ['Email subscribers and their components', [ImportSubject.emailSubscribers]],
  [
    'SMS, webhook, Slack, Teams subscribers',
    [ImportSubject.heldSubscribers, ImportSubject.subscribeAgain],
  ],
  ['Team members', [ImportSubject.teamMembers]],
  ['Custom CSS and HTML, SAML and DNS settings, integration rules', [ImportSubject.customCode]],
  ['Metric definitions; metric points', [ImportSubject.metrics]],
  ['Audience users and groups', [ImportSubject.audience]],
  ['Activity log, page analytics', [ImportSubject.logs]],
  ['Short links (`stspg.io`)', [ImportSubject.shortLinks]],
]);

/** What only the report of an import from Instatus has a line for (`instatus-report.spec.ts`). */
const ofInstatus: readonly ImportSubject[] = [
  ...[ImportSubject.hiddenEvents, ImportSubject.keptEvents],
  ...[ImportSubject.unknownThings, ImportSubject.ownPercentages],
  ...[
    ImportSubject.repeatedMaintenances,
    ImportSubject.unprovenMaintenances,
    ImportSubject.notices,
    ImportSubject.otherLanguages,
  ],
  ...[ImportSubject.hiddenComponents, ImportSubject.keptComponents],
  ...[ImportSubject.keptLeavers, ImportSubject.refusedSubscribers],
  ...[ImportSubject.unknownLeavers, ImportSubject.integrations],
];

describe('ImportPreviewService (F50, task 1802)', () => {
  it('writes nothing', async () => {
    const { importId } = await world.read();
    const { reader } = world.access.server.store;
    const countChanges = (): Promise<object[]> =>
      reader.readAll<object>({ sql: 'SELECT total_changes() AS count', values: [] });
    const rows = await world.readRows();
    const before = await countChanges();
    // Else this counts on a connection that never writes.
    expect(before).not.toEqual([{ count: 0 }]);

    await world.previews.createReport(importId);

    expect(await countChanges()).toEqual(before);
    expect(await world.readRows()).toEqual(rows);
  });

  it('has a line for every row of the move page', async () => {
    const pageUrl = new URL(
      '../../../../wiki/04-migration/from-atlassian-statuspage-v1.md',
      import.meta.url,
    );
    const text = await readFile(pageUrl, 'utf8');
    const table = text.split('## What is carried')[1]?.split('\n## ')[0] ?? '';
    const rows = [...table.matchAll(/^\| ([^|]+) \|/gm)].map(([, first]) => first).slice(1);
    const report = await preview();

    expect(rows).toEqual([...linesByRow.keys()]);
    for (const subject of [...linesByRow.values()].flat()) {
      expect(findLine(report, subject).title, subject).not.toBe('');
    }
    // Each thing has one line, and each line that says something says what and why.
    const subjects = report.lines.map(({ subject }) => subject);
    expect(subjects).not.toContain(ImportSubject.componentGroups);
    const elsewhere: readonly ImportSubject[] = [ImportSubject.componentGroups, ...ofInstatus];
    const inPreview = Object.values(ImportSubject).filter((one) => !elsewhere.includes(one));
    expect([...subjects].sort()).toEqual(inPreview.sort());
    for (const { count, subject, text: why, title } of report.lines) {
      expect(title, subject).toMatch(/^[A-Z\d]/);
      if (count !== 0) expect(why, subject).toMatch(/\.$/);
    }
  });

  it('counts what the recorded account has', async () => {
    const report = await preview();

    const counts = [
      ...[ImportSubject.components, ImportSubject.incidents, ImportSubject.maintenances],
      ...[ImportSubject.templates, ImportSubject.metrics, ImportSubject.incidentMetadata],
      ...[ImportSubject.postmortems, ImportSubject.postmortemDrafts],
    ].map((subject) => findLine(report, subject).count);
    // Statuspage lists the group among the components too, and it is none.
    expect(counts).toEqual([7, 10, 5, 3, 1, 1, 1, 1]);
    const components = findLine(report, ImportSubject.components);
    expect(components.title).toBe('7 components');
    expect(components.text).toContain('1 group');
    // The oldest was typed in afterwards: its day is not `started_at`.
    const incidents = findLine(report, ImportSubject.incidents).text;
    expect(incidents).toContain('5 Feb 2024');
    expect(incidents).toContain('3 are still open');
    const maintenances = findLine(report, ImportSubject.maintenances).text;
    expect(maintenances).toContain('1 is still to come');
    expect(maintenances).toContain('2 are going on');
  });

  it.each([
    [[true], '1 is still to come, and starts by itself here.'],
    [[false], '1 is still to come, and somebody has to start it here.'],
    [[false, false], '2 are still to come, and somebody has to start them here.'],
    [
      [true, false],
      '2 are still to come: 1 starts by itself here, and somebody has to start the other one.',
    ],
    [[true, true], '2 are still to come, and start by themselves here.'],
  ])('says which maintenances start by themselves: %j', async (switches, said) => {
    const account = readRecordedAccount();
    const planned = account.incidents.find(({ status }) => status === 'scheduled');
    if (planned === undefined) throw new Error('None is planned.');
    const incidents = switches.map((isOn, place) => ({
      ...{ ...planned, id: `planned0000${String(place)}`, scheduled_auto_in_progress: isOn },
    }));
    const line = findLine(await preview({ ...account, incidents }), ImportSubject.maintenances);
    for (const text of [line.text, line.doneText]) {
      expect(text).toContain(said);
      expect(text).not.toContain('will run here');
    }
  });

  it('lists what cannot be carried', async () => {
    const report = await preview();

    // The draft of a postmortem is in the very field that a published one is in.
    expect(findLine(report, ImportSubject.postmortemDrafts)).toMatchObject({
      ...{ outcome: ImportOutcome.left, code: 'Status/ImportIncomplete' },
      ...{ count: 1, names: ['Backfilled outage'] },
    });
    expect(findLine(report, ImportSubject.unconfirmedSubscribers)).toMatchObject({
      ...{ code: 'Status/ImportIncomplete', count: 2 },
    });
    expect(findLine(report, ImportSubject.hiddenUptime).names).toEqual(['Batch exports']);
    const left = report.lines.filter(
      ({ count, outcome }) => outcome === ImportOutcome.left && count !== 0,
    );
    expect(left.every(({ code }) => code === 'Status/ImportIncomplete')).toBe(true);
  });

  it('names the release a setting waits for', async () => {
    const report = await preview();

    expect(findLine(report, ImportSubject.onlyWhenDegraded)).toMatchObject({
      ...{ outcome: ImportOutcome.waiting, code: 'Status/NotYetHonoured', release: 'R2' },
      ...{ count: 1, names: ['Batch exports'] },
    });
    expect(findLine(report, ImportSubject.metrics)).toMatchObject({
      ...{ code: 'Status/NotYetHonoured', release: 'R3', names: ['Response time'] },
    });
    for (const { outcome, release, subject } of report.lines) {
      const isWaiting = outcome === ImportOutcome.waiting;
      expect(release, subject).toEqual(isWaiting ? expect.stringMatching(/^R\d$/) : null);
    }
  });

  it('says nothing of a setting that nobody changed at Statuspage', async () => {
    const { mailLook, posts, senderAddress, signUpSwitches } = ImportSubject;
    const subjects = [mailLook, posts, senderAddress, signUpSwitches];
    const untouched = await preview();
    for (const subject of subjects) {
      expect(findLine(untouched, subject)).toMatchObject({ count: 0, code: null, text: '' });
    }

    const changed = await preview(
      readAccountWithPage({
        ...{ notifications_email_footer: 'Larkmoor, 1 High Street', twitter_username: 'larkmoor' },
        ...{ notifications_from_email: 'sentinel@example.com', allow_rss_atom_feeds: false },
      }),
    );
    for (const subject of subjects) {
      expect(findLine(changed, subject).count, subject).toBe(1);
    }
  });

  it('counts the people added before 2024-02-29 and asks', async () => {
    const report = await preview({
      ...readRecordedAccount(),
      active: [
        ...createPeople(3, { created_at: '2024-02-28T23:59:59Z' }),
        ...createPeople(4, { created_at: '2024-02-29T00:00:00Z' }),
        // Nothing is sent to these before their channel ships, so nothing is asked about them.
        ...createPeople(2, { mode: 'sms', created_at: '2020-01-01T00:00:00Z' }),
      ],
    });

    expect(report.question).toMatchObject({ count: 3 });
    expect(report.question?.title).toContain('29 February 2024');
    expect(findLine(report, ImportSubject.emailSubscribers).count).toBe(7);

    const { choices, staging } = world;
    expect(await choices.find(report.importId)).toBeNull();
    await choices.save(report.importId, OldSubscriberChoice.keep);
    await choices.save(report.importId, OldSubscriberChoice.ask);
    expect(await choices.find(report.importId)).toBe(OldSubscriberChoice.ask);
    await staging.discard(report.importId);
    expect(await choices.find(report.importId)).toBeNull();
  });

  it('asks nothing when nobody was added before that day', async () => {
    const report = await preview({ ...readRecordedAccount(), active: createPeople(4) });

    expect(report.question).toBeNull();
  });

  it('sorts people by what can be read of them, and names nobody', async () => {
    const account = readRecordedAccount();
    const endpoint = 'https://sentinel.example.com/hook';
    const report = await preview({
      ...account,
      active: [
        ...createPeople(5),
        ...createPeople(1, { mode: 'sms', phone_number: '5550100' }),
        ...createPeople(1, { mode: 'sms', phone_number: '5550101', id: 'sms200000000' }),
        ...createPeople(1, { mode: 'webhook', endpoint }),
        ...createPeople(3, { mode: 'slack', obfuscated_channel_name: '#s***l' }),
        ...createPeople(1, { mode: 'teams', endpoint }),
        ...createPeople(1, { mode: 'teams', created_at: '2025-06-01T10:00:00Z' }),
      ],
      counts: {
        ...account.counts,
        email: { active: 9, unconfirmed: 2, quarantined: 1, total: 12 },
      },
    });

    const count = (subject: ImportSubject): number | null => findLine(report, subject).count;
    expect(count(ImportSubject.emailSubscribers)).toBe(5);
    expect(count(ImportSubject.refusedAddresses)).toBe(1);
    expect(count(ImportSubject.peopleWhoLeft)).toBe(1);
    expect(count(ImportSubject.heldSubscribers)).toBe(4);
    expect(count(ImportSubject.subscribeAgain)).toBe(4);
    // Statuspage counts nine and listed five.
    expect(count(ImportSubject.unreadSubscribers)).toBe(4);
    expect(JSON.stringify(report)).not.toMatch(/sentinel|555010|@example/);
  });

  it('says which lists Statuspage did not give', async () => {
    world.statuspage.answerFirst = (path): IStandInAnswer | null =>
      path.includes('/incident_templates') ? { status: 403, body: { error: 'no' } } : null;

    const report = await preview();

    expect(findLine(report, ImportSubject.refusedLists)).toMatchObject({
      ...{ code: 'Status/ImportIncomplete', count: 1, names: ['Templates'] },
    });
    expect(findLine(report, ImportSubject.templates).count).toBe(0);
  });

  it('knows the time zones by the names of Rails, and says when it does not know one', async () => {
    const eastern = await preview(
      readAccountWithPage({ time_zone: 'Eastern Time (US & Canada)', headline: 'All good?' }),
    );
    expect(findLine(eastern, ImportSubject.pageSettings).text).toBe(
      'Name, headline and time zone (America/New_York).',
    );
    expect(findLine(eastern, ImportSubject.timeZone).count).toBe(0);

    const unknown = await preview(readAccountWithPage({ time_zone: 'Mars/Olympus' }));
    expect(findLine(unknown, ImportSubject.pageSettings).text).toBe('Name.');
    expect(findLine(unknown, ImportSubject.timeZone)).toMatchObject({
      ...{ count: 1, names: ['Mars/Olympus'] },
    });
  });

  it('imports no page that only some people may read', async () => {
    expect((await preview()).obstacle).toBeNull();

    for (const fields of [
      { viewers_must_be_team_members: true },
      { ip_restrictions: '192.0.2.0/24' },
    ]) {
      const report = await preview(readAccountWithPage(fields));
      expect(report.obstacle?.text).toContain('Everybody could read it here');
      expect(findLine(report, ImportSubject.privatePage)).toMatchObject({
        ...{ count: 1, release: 'R5' },
      });
    }
  });

  it('has no report before everything is read', async () => {
    const stop = new AbortController();
    world.onRequest = (): void => stop.abort();
    const { importId, isComplete } = await world.read(stop.signal);

    expect(isComplete).toBe(false);
    expect(await world.previews.createReport(importId)).toBeNull();
    expect(await world.previews.createReport('nobody')).toBeNull();
  });

  it('names an outage that was set by hand and ended on the day of the import', async () => {
    const account = readRecordedAccount();
    const today = '2026-12-31';
    const incident = account.incidents.find(({ id }) => id === 'incident0002');
    if (incident === undefined) throw new Error('The account lost its incident.');
    const change = (one: (typeof account.components)[number]): typeof one =>
      ['component001', 'component003', 'component004', 'component005'].includes(one.id)
        ? { ...one, updated_at: `${today}T08:00:00Z` }
        : one;
    account.components = account.components.map(change).map((one) =>
      // This one is still down, and that comes over.
      one.id === 'component005' ? { ...one, status: 'major_outage' } : one,
    );
    for (const id of ['component001', 'component004', 'component005']) {
      account.downtime.set(`${id}/${today}`, 1_800);
    }
    // The outage of this one belongs to an incident, which comes over.
    account.incidents = [
      { ...incident, resolved_at: `${today}T08:00:00Z` },
      ...account.incidents.filter(({ id }) => id !== incident.id),
    ];

    const report = await preview(account);

    expect(findLine(report, ImportSubject.lostOutages)).toMatchObject({
      ...{ outcome: ImportOutcome.left, count: 1, names: ['API (example), 31 Dec 2026'] },
      title: 'An outage of 1 component',
      text: 'Somebody set it by hand on the day of the import, and it was over before. Statuspage does not say when it was, so the uptime here is a little higher.',
    });
    // Of the others nobody has changed anything today, so nothing more was asked.
    const asked = world.statuspage.paths.filter((path) => path.includes(`start=${today}`));
    expect(asked).toHaveLength(4);
  });
});
