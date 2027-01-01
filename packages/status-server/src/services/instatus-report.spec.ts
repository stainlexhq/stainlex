import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ImportSubject } from '../enums/import-subject.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { PeopleGap } from '../enums/people-gap.enum.js';
import type { IImportReport, IImportReportLine } from '../interfaces/i-import-report.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import type { HostAnswer } from '../test-support/fake-guarded-fetch.spec-support.js';
import {
  type IInstatusAccount,
  readInstatusAccount,
} from '../test-support/instatus-stand-in.spec-support.js';
import { instatusPerson, listPeople } from '../test-support/instatus-people-world.spec-support.js';
import { InstatusWorld } from '../test-support/instatus-world.spec-support.js';
import { describeImportReport, describeImportResult } from './describe-import.function.js';

let world: InstatusWorld;

beforeEach(async () => {
  world = await InstatusWorld.open();
});

afterEach(() => world.close());

/** Reads an account and makes its report. */
async function preview(account?: IInstatusAccount): Promise<IImportReport> {
  if (account !== undefined) {
    await world.close();
    world = await InstatusWorld.open(account);
  }
  const { importId } = await world.read();
  const report = await world.importer.previews.createReport(importId);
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
function readAccountWithPage(fields: IJsonObject): IInstatusAccount {
  const account = readInstatusAccount();
  return { ...account, pages: account.pages.map((page) => ({ ...page, ...fields })) };
}

/** The rows of "What comes over" in the plan of this import, with the lines that say what becomes of each. */
const linesByRow: ReadonlyMap<string, readonly ImportSubject[]> = new Map([
  [
    'Name, logo, browser icon, website, contact address',
    [ImportSubject.pageSettings, ImportSubject.images],
  ],
  ['`brandColor`', [ImportSubject.linkColour, ImportSubject.otherColours]],
  [
    'Components, groups, order, descriptions, whether uptime shows',
    [
      ...[ImportSubject.components, ImportSubject.followedCompanies],
      ...[ImportSubject.hiddenComponents, ImportSubject.keptComponents],
    ],
  ],
  ['Uptime of 90 days', [ImportSubject.uptime, ImportSubject.ownPercentages]],
  [
    'Incidents, maintenances, all updates, what is open or planned',
    [
      ...[ImportSubject.incidents, ImportSubject.maintenances, ImportSubject.emptyEvents],
      ...[ImportSubject.hiddenEvents, ImportSubject.keptEvents, ImportSubject.repeatedMaintenances],
      ImportSubject.unprovenMaintenances,
      ...[ImportSubject.unknownThings, ImportSubject.updateAuthors],
    ],
  ],
  ['Templates', [ImportSubject.templates]],
  [
    'Email subscribers who are confirmed, with their components',
    [ImportSubject.emailSubscribers, ImportSubject.unconfirmedSubscribers],
  ],
  ['SMS and webhook subscribers', [ImportSubject.heldSubscribers]],
  ['Who has left', [ImportSubject.unknownLeavers]],
  ['Slack, Discord, Google Chat; Teams', [ImportSubject.subscribeAgain]],
  ['Postmortems', [ImportSubject.postmortems, ImportSubject.postmortemDrafts]],
  ['Time zone, headline, description, search setting', [ImportSubject.timeZone]],
  ['Own CSS and HTML', [ImportSubject.customCode]],
  ['Languages', [ImportSubject.otherLanguages]],
  ['General notices', [ImportSubject.notices]],
  ['Metrics', [ImportSubject.metrics]],
  ['Private pages', [ImportSubject.privatePage]],
  [
    'Team, groups of readers, monitors, on-call, email sender, analytics',
    [
      ...[ImportSubject.teamMembers, ImportSubject.audience, ImportSubject.integrations],
      ...[ImportSubject.senderAddress, ImportSubject.logs],
    ],
  ],
]);

describe('the report of an import from Instatus (F50, task 1910)', () => {
  it('has a line for everything of §2', async () => {
    const plan = new URL(
      '../../../../wiki/07-implementation/phase-4/f50-status-page-instatus-import-v1.md',
      import.meta.url,
    );
    const tables = (await readFile(plan, 'utf8')).split('## 2. ')[1]?.split('\n## ')[0] ?? '';
    const rows = [...tables.matchAll(/^\| ([^|]+) \|/gm)]
      .map(([, first]) => first)
      .filter((first) => !['From Instatus', 'Stays there'].includes(first ?? ''));
    expect(rows).toEqual([...linesByRow.keys()]);

    const report = await preview({
      ...readInstatusAccount(),
      people: [{ ...instatusPerson('ada') }],
    });
    for (const subject of [...linesByRow.values()].flat()) {
      expect(findLine(report, subject).title, subject).toMatch(/^[A-Z\d]/);
    }
    const subjects = report.lines.map(({ subject }) => subject);
    expect(new Set(subjects).size).toBe(subjects.length);
    for (const { count, subject, text } of report.lines) {
      if (count !== 0) expect(text, subject).toMatch(/\.$/);
    }
  });

  it('never says Statuspage in an import from Instatus', async () => {
    const report = await preview();
    const result = await world.importAll();
    const said = [
      ...[JSON.stringify(report), describeImportReport(report)],
      ...[JSON.stringify(result), describeImportResult(result)],
    ].join('\n');
    expect(said).not.toMatch(/statuspage|atlassian/iu);
    expect(said).not.toMatch(/emails about|\b(?:safe|secure|sandboxed)\b/iu);
    expect(describeImportReport(report)).toContain('Import Larkmoor from Instatus');
    expect(describeImportReport(report)).toContain('What stays at Instatus');
  });

  it('counts what the page does not show, and names none of it', async () => {
    const hidden = readInstatusAccount().incidents.filter(
      ({ visibilityState }) => visibilityState !== 'PUBLISHED',
    );
    expect(hidden.length).toBeGreaterThan(0);
    const report = await preview();
    expect(findLine(report, ImportSubject.hiddenEvents)).toMatchObject({
      ...{ count: hidden.length, names: [] },
      title: `${String(hidden.length)} incidents that your page does not show`,
    });
    const said = JSON.stringify(report);
    for (const { name } of hidden) expect(said).not.toContain(JSON.stringify(name).slice(1, -1));
  });

  it('names what stays: notices, languages, own CSS and HTML, and a colour that is none here', async () => {
    const report = await preview(
      readAccountWithPage({
        ...{ cssGlobal: 'a { color: red }', htmlHeadAfter: '<script></script>' },
        translations: { name: { en: 'Larkmoor', fr: 'Larkmoor FR' } },
        ...{ brandColor: 'rgba(1, 2, 3, 0.5)', logoUrl: 'https://instatus.com/logo.png' },
      }),
    );
    expect(findLine(report, ImportSubject.notices).count).toBe(1);
    expect(findLine(report, ImportSubject.otherLanguages).names).toEqual(['French']);
    expect(findLine(report, ImportSubject.customCode).names).toEqual(['CSS', 'HTML']);
    expect(findLine(report, ImportSubject.otherImages).names).toEqual(['Logo']);
    expect(findLine(report, ImportSubject.linkColour).count).toBe(0);
    expect(findLine(report, ImportSubject.otherColours).text).toContain('Choose yours');
  });

  it('asks about everybody who is confirmed, and says why', async () => {
    const people = ['ada', 'bob'].map((name) => ({ ...instatusPerson(name) }));
    const report = await preview({ ...readInstatusAccount(), people });
    expect(report.question).toMatchObject({
      ...{ count: 2, title: '2 people are confirmed at Instatus' },
    });
    expect(report.question?.text).toContain('Instatus does not say who was');
    expect(report).not.toHaveProperty('peopleGap');
    expect(findLine(report, ImportSubject.unknownLeavers)).toMatchObject({
      ...{ count: 1, title: 'Who left before your first import' },
    });
  });

  it.each([
    [[], '2 are still to come, and somebody has to start them here.'],
    [['Changing the lamp'], ': 1 starts by itself here, and somebody has to start the other one.'],
    [
      ['Changing the lamp', 'Oiling the winch'],
      '2 are still to come, and start by themselves here.',
    ],
  ])('says which maintenances start by themselves: %j', async (selfStarting, said) => {
    const account = readInstatusAccount();
    const maintenances = account.maintenances.map((one) => ({
      ...one,
      autoStart: selfStarting.includes(one.name as string),
    }));
    const report = describeImportReport(await preview({ ...account, maintenances }));
    for (const text of [report, describeImportResult(await world.importAll())]) {
      expect(text).toContain(said);
      expect(text).not.toContain('will run here');
    }
  });

  it('says what becomes of people who never confirmed, whom it does not read', async () => {
    const people = [{ ...instatusPerson('ada', { confirmed: false }) }];
    const report = await preview({ ...readInstatusAccount(), people });
    expect(report.question).toBeNull();
    const line = findLine(report, ImportSubject.unconfirmedSubscribers);
    expect(line).toMatchObject({ count: 1, title: 'Subscribers who never confirmed' });
    expect(line.text).toContain('they are not read');
    await world.importAll();
    expect(JSON.stringify(await world.readRows())).not.toContain('ada@example.com');
  });

  it('says that only the new ones are meant when others are here already', async () => {
    const people = ['ada', 'bob', 'cyd'].map((name) => ({ ...instatusPerson(name) }));
    await world.close();
    world = await InstatusWorld.open({ ...readInstatusAccount(), people });
    await world.importAll(OldSubscriberChoice.keep);
    people.push({ ...instatusPerson('dan') });
    world.access.clock.advance(3_700_000);
    const { importId } = await world.read();
    const report = await world.importer.previews.createReport(importId);
    expect(report?.question).toMatchObject({
      ...{ count: 1, title: '1 new person is confirmed at Instatus' },
    });
  });

  it('has no preview while only a part of the people is read after another key', async () => {
    const { importId } = await world.read();
    expect(await world.importer.previews.createReport(importId)).not.toBeNull();
    world.instatus.account.people = listPeople(250).map((person) => ({ ...person }));
    const stop = new AbortController();
    world.onRequest = (path): void => {
      if (path.includes('/subscribers') && path.includes('page=2')) stop.abort();
    };

    expect(await world.read(stop.signal)).toEqual({ importId, isComplete: false });
    expect(await world.importer.previews.createReport(importId)).toBeNull();

    world.onRequest = (): void => undefined;
    expect(await world.read()).toEqual({ importId, isComplete: true });
    const report = await world.importer.previews.createReport(importId);
    expect(report?.question?.count).toBe(250);
  });

  it('says why the people stay, and has no other line about them', async () => {
    const refused = await preview();
    expect(refused.peopleGap).toBe(PeopleGap.refused);
    const { text } = findLine(refused, ImportSubject.refusedSubscribers);
    expect(text).toContain('Make a key with the role Member there and import again');
    const people = [{ ...instatusPerson('ada'), confirmed: 'yes' }];
    const unexpected = await preview({ ...readInstatusAccount(), people });
    expect(unexpected.peopleGap).toBe(PeopleGap.unexpected);
    expect(findLine(unexpected, ImportSubject.refusedSubscribers).text).toContain(
      'Their list is not as this release expects it',
    );
    for (const report of [refused, unexpected]) {
      expect(report.question).toBeNull();
      expect(describeImportReport(report)).not.toMatch(/\b0 |email subscriber/u);
    }
  });

  it('names the incident of a postmortem that its public page does not show', async () => {
    world.answerIncidentPage = (): HostAnswer => ({ text: '<p>Nothing of it</p>' });
    const report = await preview();
    expect(findLine(report, ImportSubject.postmortemDrafts)).toMatchObject({
      ...{ count: 1, names: ['Checkout is slow'] },
      title: '1 postmortem that we could not find on your public page',
    });
    expect(findLine(report, ImportSubject.postmortems).count).toBe(0);
  });

  it('names what the page does not show, and says of those that are here already that readers see them', async () => {
    await world.importAll();
    const { account } = world.instatus;
    const [first] = account.components.filter(({ isParent }) => isParent !== true);
    account.unlistedIds.push(first?.id as string);
    world.access.clock.advance(3_700_000);
    const { importId } = await world.read();
    const report = await world.importer.previews.createReport(importId);
    if (report === null) throw new Error('There is no report.');

    expect(findLine(report, ImportSubject.hiddenComponents)).toMatchObject({
      ...{ count: 1, names: [first?.name], title: '1 component that your page does not show' },
      text: 'They stay at Instatus with their uptime. Incidents come over without their names.',
    });
    expect(findLine(report, ImportSubject.keptComponents)).toMatchObject({
      ...{ count: 1, names: [first?.name], title: '1 of them is here already' },
      text: 'They stay as they are here, and readers see them. Delete them here if nobody should.',
    });
    expect(JSON.stringify(report)).not.toContain('everybody will see them');
  });

  it('names the incidents that were made private there after they came over, as they are called here', async () => {
    await world.importAll();
    const row = world.instatus.account.incidents.find(
      ({ id }) => id === 'cm0checkoutslow0000000000',
    );
    Object.assign(row ?? {}, { visibilityState: 'UNPUBLISHED', name: 'Secret since' });
    world.access.clock.advance(3_700_000);
    const { importId } = await world.read();
    const report = await world.importer.previews.createReport(importId);
    if (report === null) throw new Error('There is no report.');

    expect(findLine(report, ImportSubject.hiddenEvents)).toMatchObject({ count: 3, names: [] });
    expect(findLine(report, ImportSubject.keptEvents)).toMatchObject({
      ...{ count: 1, names: ['Checkout is slow'], title: '1 of them is here already' },
      text: 'They stay as they are here, and readers see them. Delete them here if nobody should.',
    });
    // Of the others nothing is kept but their number, and of this one nothing that only the team knows there.
    const staged = JSON.stringify(await world.readRows());
    expect(staged).not.toContain('Secret since');
    const others = world.instatus.account.incidents.filter(
      ({ id, visibilityState }) => visibilityState !== 'PUBLISHED' && id !== row?.id,
    );
    expect(others).toHaveLength(2);
    for (const { id } of others) expect(staged).not.toContain(id);

    const { lines } = await world.importAll();
    expect(lines.find(({ subject }) => subject === ImportSubject.keptEvents)?.names).toEqual([
      'Checkout is slow',
    ]);
    const { reader } = world.access.server.store;
    const sql = "SELECT name FROM incident WHERE id = 'cm0checkoutslow0000000000'";
    expect(await reader.readAll({ sql, values: [] })).toEqual([{ name: 'Checkout is slow' }]);
  });

  it('names no incident any more that is public there again', async () => {
    await world.importAll();
    const row = world.instatus.account.incidents.find(
      ({ id }) => id === 'cm0checkoutslow0000000000',
    );
    Object.assign(row ?? {}, { visibilityState: 'UNPUBLISHED' });
    world.access.clock.advance(3_700_000);
    const stop = new AbortController();
    world.onRequest = (path): void => {
      if (path.includes('/templates')) stop.abort();
    };
    await world.read(stop.signal);
    world.onRequest = (): void => undefined;
    Object.assign(row ?? {}, { visibilityState: 'PUBLISHED' });
    world.access.clock.advance(3_700_000);

    const report = await preview();

    expect(findLine(report, ImportSubject.keptEvents).count).toBe(0);
    expect(findLine(report, ImportSubject.hiddenEvents).count).toBe(2);
  });

  it('says that a postmortem stays here when nobody can find it at Instatus any more', async () => {
    await world.importAll();
    world.answerIncidentPage = (): HostAnswer => ({ text: '<p>Nothing of it</p>' });
    world.access.clock.advance(3_700_000);
    const { importId } = await world.read();
    const report = await world.importer.previews.createReport(importId);
    if (report === null) throw new Error('There is no report.');
    expect(findLine(report, ImportSubject.postmortemDrafts).text).toMatch(
      / 1 of them is here already, and stays as it is\.$/,
    );
  });

  it('names the maintenances that the public page does not show, and says which are here already', async () => {
    await world.importAll();
    world.answerMaintenancePage = (): HostAnswer => ({ status: 404 });
    world.access.clock.advance(3_700_000);

    const line = findLine(await preview(), ImportSubject.unprovenMaintenances);

    expect(line).toMatchObject({
      ...{ count: 2, names: ['Moving the buoy', 'Repainting the pier'] },
      title: '2 maintenances that we could not find on your public page',
    });
    expect(line.text).toMatch(/ 1 of them is here already, and stays as it is\.$/);
  });

  it('says that the zone has to be set here, and brings nothing that is hidden for its uptime', async () => {
    const report = await preview();
    const { text } = findLine(report, ImportSubject.timeZone);
    expect(text).toContain('Set the zone in the settings, then import again');
    expect(report.lines.map(({ subject }) => subject)).not.toContain(ImportSubject.hiddenUptime);
  });
});
