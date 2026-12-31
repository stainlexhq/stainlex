import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { PublishResult } from '../enums/publish-result.enum.js';
import {
  copyFile,
  minuteMs,
  openRequest,
  readEvent,
  say,
  setComponent,
  type OpenDatabase,
} from './emergency-intake-requests.spec-support.js';
import { IntakeWorld } from './emergency-intake-world.spec-support.js';
import { toFileRequest } from './emergency-page.spec-support.js';

const { majorOutage, partialOutage } = ComponentStatus;

/** Defines the test of a file about an incident that came from another status page (F50, task 1907). */
function defineImportedIncidentTest(openDatabase: OpenDatabase): void {
  it('takes an update without the admin on a long id', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    // As an import from Instatus brings it.
    const id = 'cl9x2m1q8zp0000k3j9xabcde1';
    const { nowMs } = world.page.clock;
    await world.page.database.writeBatch([
      {
        sql: `INSERT INTO incident (id, pageId, kind, state, name, impact, origin, startedAt, createdAt, updatedAt, publishedAt)
  VALUES (?1, 'page', 'incident', 'investigating', 'Exports are late', 'minor', 'import', ?2, ?2, ?2, ?2)`,
        values: [id, nowMs],
      },
      { sql: 'UPDATE page SET revision = revision + 1', values: [] },
    ]);
    await world.publish();
    world.wait(minuteMs);
    const text = await world.write(say(id, 'Still looking.'));
    world.wait(minuteMs);
    const end = await world.write(say(id, 'It is over.', true));
    expect((await readEvent(world, id)).state).toBe('resolved');

    await world.publish();
    expect((await world.readEntries()).map(({ state }) => state)).toEqual(['takenIn', 'takenIn']);
    const incident = await world.page.services.incidents.read('page', id);
    expect(incident?.updates.map((update) => update.id)).toEqual([text.id, end.id]);
  });
}

/**
 * Defines the tests of files that fit.
 *
 * @param openDatabase - opens a new database.
 */
export function defineFitTests(openDatabase: OpenDatabase): void {
  defineImportedIncidentTest(openDatabase);

  it('publishes once for a file, and not again when the file is gone', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    // While a component is down its uptime falls, which is news every minute.
    const fields = { name: 'Slow', state: IncidentState.investigating, message: 'We are looking.' };
    await world.write({
      incidentId: null,
      change: { action: EmergencyAction.openIncident, fields },
    });
    const pass = world.buildPass();
    for (const result of [PublishResult.published, PublishResult.unchanged]) {
      world.wait(minuteMs);
      expect((await pass.publish()).result).toBe(result);
      expect(await world.listFileIds()).toEqual([]);
    }
  });

  it('sends the later files through the rules again when one comes late', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const opened = await world.write(openRequest);
    world.wait(5 * minuteMs);
    const text = await world.write(say(opened.incidentId, 'Still looking.'));
    await world.publish();
    expect((await readEvent(world, opened.incidentId)).state).toBe('investigating');

    // Somebody ended it a second before that text, and their file gets here only now.
    const { change } = say(null, 'It is over.', true);
    const end = copyFile({ ...text, ...change }, 'endend000001', -1000);
    await world.putFile(end, end.id);
    await world.publish();
    const { state, updates } = await readEvent(world, opened.incidentId);
    expect(state).toBe('resolved');
    expect(updates.map(({ id }) => id)).toEqual([text.id, end.id, opened.id]);
    const incident = await world.page.services.incidents.read('page', opened.incidentId ?? '');
    expect(incident?.updates.map((update) => update.state)).toEqual([
      ...[IncidentState.investigating, IncidentState.resolved, IncidentState.resolved],
    ]);
  });

  it('never emails for a file taken in', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const opened = await world.write(openRequest);
    await world.write(say(opened.incidentId, 'Still looking.'));
    await world.write(say(opened.incidentId, 'It is over.', true));
    await world.publish();

    const { reader } = world.page.store;
    const readAll = (sql: string): Promise<object[]> => reader.readAll({ sql, values: [] });
    expect(await readAll('SELECT isTellingWanted, isTold FROM incidentUpdate')).toEqual(
      Array.from({ length: 3 }, () => ({ isTellingWanted: 0, isTold: 0 })),
    );
  });
}

/**
 * Defines the tests of the times of the files.
 *
 * @param openDatabase - opens a new database.
 */
export function defineTimeTests(openDatabase: OpenDatabase): void {
  it('takes in a file from a clock that is ahead, and the files after it', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const { incidentId } = await world.write(openRequest, 20 * minuteMs);
    const update = await world.write(say(incidentId, 'It is a certificate.'));
    const before = await readEvent(world, incidentId);

    await world.publish();
    expect(await readEvent(world, incidentId)).toEqual(before);
    expect(await world.readEntries()).toMatchObject([{ state: 'takenIn' }, { state: 'takenIn' }]);
    expect((await world.readModel()).components[1]).toMatchObject({ shownStatus: majorOutage });

    // Who goes on in the admin comes after it all the same.
    await world.page.services.incidents.update(toFileRequest({ id: 'answer' }), incidentId ?? '', {
      ...{ state: IncidentState.resolved, message: 'It is over.' },
    });
    await world.publish();
    const { state, updates } = await readEvent(world, incidentId);
    expect(state).toBe('resolved');
    expect(updates[0]).toMatchObject({ text: 'It is over.' });
    expect(updates[1]).toMatchObject({ id: update.id, text: 'It is a certificate.' });
  });

  it('counts a status set by hand from when it was set, whichever file comes first', async () => {
    for (const isLateFirst of [false, true]) {
      const world = await IntakeWorld.open(await openDatabase());
      const first = await world.write(setComponent(majorOutage));
      world.wait(5 * minuteMs);
      const second = await world.write(setComponent(partialOutage));
      const whole = await world.readModel();
      world.wait(30 * minuteMs);

      const late = isLateFirst ? second : first;
      await world.target.delete(`emergency/${late.id}.json`);
      await world.publish();
      await world.putFile(late, late.id);
      await world.publish();

      const { components } = await world.readModel();
      expect(components[0]).toMatchObject({ shownStatus: partialOutage, ownStatus: partialOutage });
      expect(components[0]?.uptime?.spans).toEqual(whole.components[0]?.uptime?.spans);
    }
  });
}
