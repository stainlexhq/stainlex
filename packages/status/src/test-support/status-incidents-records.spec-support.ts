import { expect, it } from 'vitest';

import type { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import type { IChangeDetail } from '../interfaces/i-change-detail.js';
import type { IChangeRow } from '../interfaces/i-change-row.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
  openEvent,
  readComponent,
  writeIncident,
} from './status-components-fixture.spec-support.js';
import {
  countRows,
  describeOpening,
  expectRefused,
  requireRead,
  say,
} from './status-incidents-fixture.spec-support.js';
import {
  type IStatusStoreDatabases,
  readEverything,
  readRevision,
  startMs,
} from './status-store-fixture.spec-support.js';

/** The tests of ids and repeats. */
function defineIdTests(databases: IStatusStoreDatabases): void {
  it('opens an incident once, with the ids that were chosen without the admin', async () => {
    const { firstContent, secondContent } = await openComponentServers(databases);
    const opening = describeOpening('identified', { id: 'kctbh9vrtdwd', updateId: 'abc123def456' });

    const record = await firstContent.incidents.open(describeRequest('i'), opening);
    const repeat = await secondContent.incidents.open(describeRequest('i'), opening);

    expect(record.target).toEqual({ kind: 'incident', id: 'kctbh9vrtdwd' });
    expect(repeat).toEqual(record);
    expect(await requireRead(firstContent, 'kctbh9vrtdwd')).toEqual({
      ...{ id: 'kctbh9vrtdwd', state: 'identified', name: 'Payments fail', impact: 'none' },
      ...{ impactOverride: null, origin: 'person', isAutomatic: false, isBackfilled: false },
      ...{ startedAt: startMs, createdAt: startMs, updatedAt: startMs, publishedAt: startMs },
      ...{ monitoringAt: null, resolvedAt: null, metadataJson: null, components: [] },
      updates: [
        {
          ...{ id: 'abc123def456', state: 'identified', body: 'We are looking.' },
          ...{
            displayAt: startMs,
            createdAt: startMs,
            editedAt: null,
            isPublic: true,
            isTellingWanted: true,
          },
          components: [],
        },
      ],
    });
  });

  it('makes ids like those of Statuspage, and refuses others and those in use', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const opening = describeOpening('identified', { updateId: 'abc123def456' });
    const { target } = await incidents.open(describeRequest('i'), opening);
    expect(target.id).toMatch(/^[a-z0-9]{12}$/);
    expect((await incidents.open(describeRequest('i'), opening)).target).toEqual(target);
    const before = await readEverything(first);
    const cases = [
      [{ id: target.id }, 'idTaken'],
      [{ updateId: 'abc123def456' }, 'idTaken'],
      [{ id: 'Not/An-Id' }, 'idUnreadable'],
    ] as const;

    for (const [parts, refusal] of cases) {
      const attempt = incidents.open(describeRequest('x'), describeOpening('identified', parts));
      await expect(attempt).rejects.toMatchObject({ refusal });
    }

    expect(await readEverything(first)).toEqual(before);
  });
}

/** The test of what does not fit. */
function defineRefusalTests(databases: IStatusStoreDatabases): void {
  it('refuses texts that do not fit, and writes nothing', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [name, message] = ['n'.repeat(255), 'm'.repeat(25_000)];
    const opening = describeOpening('investigating', { name, message });
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    const before = await readEverything(first);
    const request = describeRequest('x');
    const [noEnd, noStart] = [{ startedAt: startMs }, { displayAt: startMs }];

    await expectRefused([
      ['nameMissing', incidents.change(request, id, { name: ' ' })],
      ['nameTooLong', incidents.change(request, id, { name: `${name}n` })],
      ['messageMissing', incidents.update(request, id, { message: ' ' })],
      ['messageTooLong', incidents.update(request, id, { message: `${message}m` })],
      ['updateMissing', incidents.editUpdate(request, id, 'absent', { message: 'New' })],
      ['pastTimesMissing', incidents.open(request, describeOpening('resolved', noEnd))],
      ['pastTimesMissing', incidents.open(request, describeOpening('resolved', noStart))],
      ['Status/TargetMissing', incidents.update(request, 'absent', { message: 'New' })],
      ['Status/TargetMissing', incidents.delete(request, 'absent')],
    ]);

    expect(await readEverything(first)).toEqual(before);
  });

  it('refuses components that are not on the page, and planned downtime', async () => {
    const { first, firstContent } = await openComponentServers(databases);
    const { incidents, components } = firstContent;
    const [api = '', old = ''] = await createComponents(firstContent, 'API', 'Old');
    await components.archive(describeRequest('archive'), old);
    await writeIncident(first, 'd', [openEvent('upgrade', 'maintenance', 'scheduled')]);
    const claims = { components: [say(api, 'major_outage')] };
    const opening = describeOpening('investigating', claims);
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    const before = await readEverything(first);
    const [request, message] = [describeRequest('x'), 'Over.'];
    const state = 'resolved' as IncidentState;
    const archived = [say(old, 'operational')];

    await expectRefused([
      ['claimAfterResolving', incidents.update(request, id, { state, message, ...claims })],
      ['Status/TargetMissing', incidents.update(request, id, { message, components: archived })],
      ['Status/TargetMissing', incidents.update(request, 'upgrade', { message })],
    ]);

    expect(await readEverything(first)).toEqual(before);
  });
}

/** The test of two people at one incident. */
function defineConflictTests(databases: IStatusStoreDatabases): void {
  it('asks a person whose incident somebody else has updated', async () => {
    const { first, firstContent, secondContent } = await openComponentServers(databases);
    const opening = describeOpening('investigating');
    const { target } = await firstContent.incidents.open(describeRequest('i'), opening);
    const request = describeRequest('a', await readRevision(first));
    await secondContent.incidents.update(describeRequest('b'), target.id, { message: 'Theirs' });

    await expect(
      firstContent.incidents.update(request, target.id, { message: 'Mine' }),
    ).rejects.toMatchObject({
      ownTexts: [{ name: 'message', text: 'Mine' }],
      changesMeanwhile: [{ writtenTexts: [{ name: 'message', text: 'Theirs' }] }],
    });
  });
}

/** The test of an edited update. */
function defineEditTests(databases: IStatusStoreDatabases): void {
  it('keeps the old text of an edited update in the change log', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const opening = describeOpening('investigating', { updateId: 'abc123def456' });
    const { target } = await incidents.open(describeRequest('i'), opening);
    firstClock.nowMs = startMs + 1000;

    const message = 'We are looking at card payments.';
    await incidents.editUpdate(describeRequest('e'), target.id, 'abc123def456', { message });

    const [edited] = (await requireRead(firstContent, target.id)).updates;
    expect(edited).toMatchObject({
      ...{ body: message, editedAt: startMs + 1000 },
      ...{ displayAt: startMs, state: 'investigating' },
    });
    const [row] = await first.reader.readAll<IChangeRow>({
      sql: "SELECT at, actorId, detailJson FROM change WHERE id = 'e'",
      values: [],
    });
    expect(row).toMatchObject({ at: startMs + 1000, actorId: 'anna' });
    const detail = JSON.parse(row?.detailJson ?? '') as IChangeDetail;
    expect(detail.replacedTexts).toEqual([{ name: 'message', text: 'We are looking.' }]);
    expect(detail.writtenTexts).toEqual([
      { name: 'updateId', text: 'abc123def456' },
      { name: 'message', text: message },
    ]);
  });
}

/** The test of a deleted incident. */
function defineDeleteTests(databases: IStatusStoreDatabases): void {
  it('deletes an incident with all its children and keeps its text in the log', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const opening = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    const { target } = await incidents.open(describeRequest('i'), opening);
    firstClock.nowMs = startMs + 1000;
    await incidents.update(describeRequest('u'), target.id, { message: 'Still looking.' });

    const record = await incidents.delete(describeRequest('d'), target.id);

    expect(record).toMatchObject({
      ...{ action: 'delete', actor: { kind: 'member', id: 'anna' }, atMs: startMs + 1000 },
      replacedTexts: [
        { name: 'name', text: 'Payments fail' },
        { name: 'state', text: 'investigating' },
        { name: 'message', text: 'We are looking.' },
        { name: 'displayAt', text: '2026-12-29T00:00:00.000Z' },
        { name: 'message', text: 'Still looking.' },
        { name: 'displayAt', text: '2026-12-29T00:00:01.000Z' },
      ],
    });
    expect(await incidents.read('page', target.id)).toBeNull();
    const isOfIncident = `incidentId = '${target.id}'`;
    expect(await countRows(first, 'incidentUpdate', isOfIncident)).toBe(0);
    expect(await countRows(first, 'incidentComponent', isOfIncident)).toBe(0);
    expect((await readComponent(firstContent, api)).shownStatus).toBe('operational');
  });
}

/** The test of the impact from the start of an incident to its end. */
function defineImpactCourseTests(databases: IStatusStoreDatabases): void {
  it('has the present impact while it is open, and the worst one once it is over', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    const opening = describeOpening('investigating', {
      components: [say(api, 'major_outage'), say(web, 'major_outage')],
    });
    const { target } = await incidents.open(describeRequest('i'), opening);
    expect((await requireRead(firstContent, target.id)).impact).toBe('critical');

    firstClock.nowMs += 1000;
    const better = {
      ...{ state: 'monitoring' as IncidentState, message: 'It is better.' },
      components: [say(api, 'operational'), say(web, 'degraded_performance')],
    };
    await incidents.update(describeRequest('u1'), target.id, better);
    expect((await requireRead(firstContent, target.id)).impact).toBe('minor');

    firstClock.nowMs += 1000;
    const resolving = { state: 'resolved' as IncidentState, message: 'It is over.' };
    await incidents.update(describeRequest('u2'), target.id, resolving);
    expect((await requireRead(firstContent, target.id)).impact).toBe('critical');
  });
}

/** The tests of the impact. */
function defineImpactTests(databases: IStatusStoreDatabases): void {
  it('works out the impact again with each update', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    const opening = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    const impacts: string[] = [(await requireRead(firstContent, id)).impact];
    const said = [say(web, 'degraded_performance'), say(api, 'partial_outage')];
    for (const [number, component] of said.entries()) {
      const update = { message: 'More.', components: [component] };
      await incidents.update(describeRequest(`u${String(number)}`), id, update);
      impacts.push((await requireRead(firstContent, id)).impact);
    }
    expect(impacts).toEqual(['critical', 'major', 'minor']);
  });

  it('keeps the last impact once its components work again', async () => {
    const { firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const opening = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    const { target } = await incidents.open(describeRequest('i'), opening);
    firstClock.nowMs += 1000;
    const working = { message: 'It works.', components: [say(api, 'operational')] };
    const watching = { ...working, state: 'monitoring' as IncidentState };
    await incidents.update(describeRequest('u1'), target.id, watching);
    expect((await requireRead(firstContent, target.id)).impact).toBe('critical');

    firstClock.nowMs += 1000;
    const resolving = { state: 'resolved' as IncidentState, message: 'It is over.' };
    await incidents.update(describeRequest('u2'), target.id, resolving);
    expect((await requireRead(firstContent, target.id)).impact).toBe('critical');
  });

  it('keeps the impact a person chose beside the one it works out', async () => {
    const { firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const opening = describeOpening('investigating');
    const { id } = (await incidents.open(describeRequest('i'), opening)).target;
    const impactOverride = 'major' as IncidentImpact;
    const record = await incidents.change(describeRequest('c1'), id, { impactOverride });
    expect(record.replacedTexts).toEqual([{ name: 'impactOverride', text: '' }]);
    expect(await requireRead(firstContent, id)).toMatchObject({
      ...{ impact: 'none', impactOverride: 'major' },
    });
    await incidents.change(describeRequest('c2'), id, { impactOverride: null });
    expect((await requireRead(firstContent, id)).impactOverride).toBeNull();
  });
}

/**
 * The tests of what an incident holds and what the log keeps of it (F50, SP-29, SP-31, SP-33, SP-34, SP-37).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineIncidentRecordTests(databases: IStatusStoreDatabases): void {
  defineIdTests(databases);
  defineRefusalTests(databases);
  defineConflictTests(databases);
  defineEditTests(databases);
  defineDeleteTests(databases);
  defineImpactTests(databases);
  defineImpactCourseTests(databases);
}
