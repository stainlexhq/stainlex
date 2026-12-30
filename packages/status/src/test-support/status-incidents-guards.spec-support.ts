import { expect, it } from 'vitest';

import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import { SiteRowsService } from '../services/site-rows.service.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
} from './status-components-fixture.spec-support.js';
import {
  countRows,
  describeOpening,
  expectRefused,
  requestAs,
  requireRead,
  say,
} from './status-incidents-fixture.spec-support.js';
import {
  type IStatusStoreDatabases,
  readEverything,
  startMs,
} from './status-store-fixture.spec-support.js';

/** The empty time of a Go program, and the last moment before and the first after the years a page can show. */
const [yearOne, tooEarly, tooLate] = [
  Date.parse('0001-01-01T00:00:00Z'),
  Date.UTC(2000, 0) - 1,
  Date.UTC(2101, 0),
];

/** The tests of ids that belong to something else. */
function defineOwnershipTests(databases: IStatusStoreDatabases): void {
  it('refuses the id of another update, and of a deleted incident whose downtime counts', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const chosen = { id: 'deletedone01', components: [say(api, 'major_outage')] };
    await incidents.open(describeRequest('i1'), describeOpening('investigating', chosen));
    firstClock.nowMs = startMs + 1000;
    await incidents.delete(describeRequest('d'), 'deletedone01');
    const kept = describeOpening('investigating', { updateId: 'takenupdate1' });
    await incidents.open(describeRequest('i2'), kept);
    const { id } = (await incidents.open(describeRequest('i3'), describeOpening('investigating')))
      .target;
    const before = await readEverything(first);

    const update = { message: 'Mine.', updateId: 'takenupdate1' };
    await expectRefused([
      ['idTaken', incidents.update(describeRequest('u'), id, update)],
      ['idTaken', incidents.open(describeRequest('i4'), describeOpening('investigating', chosen))],
    ]);

    expect(await readEverything(first)).toEqual(before);
  });

  it('knows an incident on its own page only', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const { target } = await incidents.open(describeRequest('i'), describeOpening('investigating'));

    expect(await incidents.read('other', target.id)).toBeNull();
  });
}

/** Tries a moment of a wrong year in every place that takes one: the field, and what came of it. */
async function tryWrongYears(
  content: IStatusContentServices,
): Promise<ReadonlyArray<readonly [string, Promise<unknown>]>> {
  const { components, downtimes, incidents } = content;
  const [api = ''] = await createComponents(content, 'API');
  const opening = describeOpening('investigating');
  const first = { ...opening, updateId: 'firstupdate1' };
  const { id } = (await incidents.open(describeRequest('i'), first)).target;
  const planned = { name: 'Upgrade', message: 'Planned.', scheduledFor: startMs };
  const window = { ...planned, scheduledUntil: startMs + 1000 };
  const { target } = await downtimes.open(describeRequest('d'), window);
  const request = describeRequest('x');
  const past = describeOpening('resolved', { startedAt: yearOne, displayAt: startMs });
  const late = { message: 'Now.', displayAt: tooLate };
  return [
    ['startedAt', incidents.open(request, { ...opening, startedAt: yearOne })],
    ['startedAt', incidents.open(request, past)],
    ['startedAt', incidents.preview(request, { ...opening, startedAt: tooEarly }, startMs)],
    ['displayAt', incidents.open(request, { ...opening, displayAt: tooEarly })],
    ['startedAt', incidents.change(request, id, { startedAt: 0 })],
    ['displayAt', incidents.change(request, id, late)],
    ['displayAt', incidents.update(request, id, late)],
    ['displayAt', incidents.editUpdate(request, id, 'firstupdate1', { displayAt: 0 })],
    ['scheduledFor', downtimes.open(request, { ...window, scheduledFor: yearOne })],
    ['scheduledUntil', downtimes.open(request, { ...window, scheduledUntil: tooLate })],
    ['scheduledFor', downtimes.change(request, target.id, { scheduledFor: tooEarly })],
    ['scheduledUntil', downtimes.change(request, target.id, { scheduledUntil: tooLate })],
    ['displayAt', downtimes.update(request, target.id, late)],
    ['startDate', components.change(request, api, { startDate: '0999-01-01' })],
    ['startDate', components.create(request, { name: 'Web', startDate: '1970-01-01' })],
  ];
}

/** The tests of the times that no page could be drawn with. */
function defineMomentRangeTests(databases: IStatusStoreDatabases): void {
  it('refuses a moment outside the years 2000 to 2100, whatever it is of, and names it', async () => {
    const { first, firstContent } = await openComponentServers(databases);

    const attempts = await tryWrongYears(firstContent);
    const results = await Promise.allSettled(attempts.map(([, attempt]) => attempt));

    expect(results).toMatchObject(
      attempts.map(([field]) => ({ reason: { refusal: 'momentOutOfRange', field } })),
    );
    expect(await countRows(first, 'change', "id = 'x'")).toBe(0);
  });

  it('takes the first and the last moment of those years', async () => {
    const { firstContent } = await openComponentServers(databases);
    const oldest = describeOpening('resolved', { startedAt: tooEarly + 1, displayAt: startMs });
    await firstContent.incidents.open(describeRequest('i'), oldest);
    const window = { scheduledFor: startMs, scheduledUntil: tooLate - 1 };
    const opening = { name: 'Upgrade', message: 'Planned.', ...window };
    const { target } = await firstContent.downtimes.open(describeRequest('d'), opening);
    expect(await firstContent.downtimes.read('page', target.id)).toMatchObject(window);
  });
}

/** The test of what is kept for the release that tells people. */
function defineTellingTest(databases: IStatusStoreDatabases): void {
  it('keeps whether people are to be told of an update, and does not call it edited', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const opening = describeOpening('investigating', { updateId: 'firstupdate1' });
    const quiet = { ...opening, isTellingWanted: false };
    const { id } = (await incidents.open(describeRequest('i'), quiet)).target;
    await incidents.update(describeRequest('u'), id, { message: 'More.' });
    const { updates } = await requireRead(firstContent, id);
    expect(updates.map(({ isTellingWanted }) => isTellingWanted)).toEqual([false, true]);

    const edit = { isTellingWanted: true };
    const record = await incidents.editUpdate(describeRequest('e'), id, 'firstupdate1', edit);

    const [edited] = (await requireRead(firstContent, id)).updates;
    expect(edited).toMatchObject({ isTellingWanted: true, editedAt: null });
    expect(record.replacedTexts).toEqual([{ name: 'isTellingWanted', text: 'false' }]);
    expect(await countRows(first, 'incidentUpdate', 'isTold = 1')).toBe(0);
  });
}

/** The tests of a change that also says something, and of one that is only tried. */
function defineChangeTests(databases: IStatusStoreDatabases): void {
  it('writes a change and what is said with it at once, or neither', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const { id } = (await incidents.open(describeRequest('i'), describeOpening('investigating')))
      .target;
    const before = await requireRead(firstContent, id);
    const state = 'identified' as IncidentState;
    const renamed = { name: 'Renamed', state };

    await expectRefused([['messageMissing', incidents.change(describeRequest('x'), id, renamed)]]);
    expect(await requireRead(firstContent, id)).toEqual(before);
  });

  it('names a component in a change without a word on its status, once', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    const opening = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    const state = 'identified' as IncidentState;
    const change = {
      ...{ name: 'Renamed', state, message: 'We know why.', namedComponentIds: [api, web] },
    };
    const record = await incidents.change(describeRequest('c'), id, change);

    // Web is said to work; what is said of the API stays.
    const components = [say(api, 'major_outage'), say(web, 'operational')];
    const changed = await requireRead(firstContent, id);
    expect(changed).toMatchObject({ name: 'Renamed', state, components });
    expect(changed.updates).toHaveLength(2);
    expect(await incidents.change(describeRequest('c'), id, change)).toEqual(record);
    await incidents.change(describeRequest('n'), id, { state, name: 'Again' });
    expect((await requireRead(firstContent, id)).updates).toHaveLength(2);
  });

  it('works out a new incident as opening it would, and writes nothing', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const opening = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    const before = await readEverything(first);

    const preview = await incidents.preview(describeRequest('p'), opening, startMs);

    expect(preview).toMatchObject({ state: 'investigating', impact: 'critical' });
    const nameless = { ...opening, name: '' };
    await expectRefused([
      ['nameMissing', incidents.preview(describeRequest('p'), nameless, startMs)],
      [
        'moveNotAllowed',
        incidents.preview(describeRequest('p'), describeOpening('draft'), startMs),
      ],
    ]);
    expect(await readEverything(first)).toEqual(before);
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    const { name, state, impact, components } = await requireRead(firstContent, id);
    expect(preview).toMatchObject({ name, state, impact, components });
  });
}

/** The tests of what an edit may change, and what it leaves. */
function defineEditGuardTests(databases: IStatusStoreDatabases): void {
  it('keeps when an incident was published and who was told, whatever is edited', async () => {
    const { first, database, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const opening = describeOpening('investigating', { updateId: 'firstupdate1' });
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    await database.writeBatch([{ sql: 'UPDATE incidentUpdate SET isTold = 1', values: [] }]);
    firstClock.nowMs = startMs + 5000;

    const edit = { displayAt: startMs + 1000 };
    await incidents.editUpdate(describeRequest('e'), id, 'firstupdate1', edit);

    const incident = await requireRead(firstContent, id);
    expect(incident.publishedAt).toBe(startMs);
    // The page says "edited" when only the time was changed, too.
    expect(incident.updates).toMatchObject([
      { displayAt: startMs + 1000, editedAt: startMs + 5000, body: 'We are looking.' },
    ]);
    expect(await countRows(first, 'incidentUpdate', 'isTold = 1')).toBe(1);
  });

  defineMomentRangeTests(databases);
  defineTellingTest(databases);
  defineChangeTests(databases);

  it('refuses a text that does not fit in an edit, and a start that is still to come', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const opening = describeOpening('investigating', { updateId: 'firstupdate1' });
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    const before = await readEverything(first);
    const request = describeRequest('x');
    const later = { startedAt: startMs + 1 };

    await expectRefused([
      ['messageMissing', incidents.editUpdate(request, id, 'firstupdate1', { message: ' ' })],
      [
        'messageTooLong',
        incidents.editUpdate(request, id, 'firstupdate1', { message: 'm'.repeat(25_001) }),
      ],
      ['timeInFuture', incidents.open(request, describeOpening('investigating', later))],
      ['timeInFuture', incidents.open(requestAs('monitor', 'y'), describeOpening('draft', later))],
    ]);

    expect(await readEverything(first)).toEqual(before);
  });

  it('moves a public update past what only the team sees', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const draft = describeOpening('draft', { startedAt: startMs - 9000 });
    const { id } = (await incidents.open(requestAs('monitor', 'd'), draft)).target;
    firstClock.nowMs = startMs + 1000;
    const publishing = { state: 'investigating' as IncidentState, updateId: 'publicone001' };
    await incidents.update(describeRequest('p'), id, publishing);

    const edit = { displayAt: startMs - 5000 };
    await incidents.editUpdate(describeRequest('e'), id, 'publicone001', edit);

    const { updates } = await requireRead(firstContent, id);
    expect(updates.map(({ isPublic, displayAt }) => [isPublic, displayAt])).toEqual([
      [true, startMs - 5000],
      [false, startMs],
    ]);
  });
}

/** The tests of what follows from the timeline. */
function defineTimelineTests(databases: IStatusStoreDatabases): void {
  it('says since when an incident is under watch, not when that was last said', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const { id } = (await incidents.open(describeRequest('i'), describeOpening('monitoring')))
      .target;
    firstClock.nowMs = startMs + 1000;
    await incidents.update(describeRequest('u'), id, { message: 'Still fine.' });

    expect((await requireRead(firstContent, id)).monitoringAt).toBe(startMs);
  });

  it('shows readers two updates of one moment in the order they were written', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const opening = describeOpening('investigating', { updateId: 'aaaaaaaaaaaa' });
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    const end = { state: 'resolved' as IncidentState, message: 'Over.', updateId: 'zzzzzzzzzzzz' };
    await incidents.update(describeRequest('u'), id, end);

    const window = { startMs, firstDay: '2026-12-29', lastDay: '2026-12-29' };
    const rows = await new SiteRowsService(first.reader).readRows('page', window);

    const shown = rows?.updates.filter(({ eventId }) => eventId === id).map(({ state }) => state);
    expect(shown).toEqual(['resolved', 'investigating']);
    const { updates } = await requireRead(firstContent, id);
    expect(updates.map(({ state }) => state)).toEqual(['investigating', 'resolved']);
  });

  it('publishes the text of the draft, never one that was for the team', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const { id } = (await incidents.open(requestAs('monitor', 'd'), describeOpening('draft')))
      .target;
    const withdrawal = { state: 'withdrawn' as IncidentState, message: 'Check eu-1 passes again.' };
    await incidents.update(requestAs('monitor', 'w'), id, withdrawal);

    const state = 'resolved' as IncidentState;
    await incidents.update(describeRequest('p'), id, { state });

    const { updates } = await requireRead(firstContent, id);
    expect(updates.find(({ isPublic }) => isPublic)?.body).toBe('We are looking.');
  });
}

/**
 * The tests of what an incident protects: ids, times and texts that a mistake would overwrite or show (F50, task 1725).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineIncidentGuardTests(databases: IStatusStoreDatabases): void {
  defineOwnershipTests(databases);
  defineEditGuardTests(databases);
  defineTimelineTests(databases);
}
