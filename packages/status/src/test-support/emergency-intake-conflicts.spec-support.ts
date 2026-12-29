import { expect, it } from 'vitest';

import { ConflictDecision } from '../enums/conflict-decision.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import {
  copyFile,
  minuteMs,
  openRequest,
  readEvent,
  say,
  type OpenDatabase,
} from './emergency-intake-requests.spec-support.js';
import { IntakeWorld } from './emergency-intake-world.spec-support.js';
import { toFileRequest } from './emergency-page.spec-support.js';

const conflictCode = 'Status/EmergencyConflict';
const errorPage = '<html>Bad gateway</html>';

/** Two files of people who had not seen that the downtime was cancelled. */
interface ILateFinishes {
  incidentId: string | null;
  /** Finishes it, and says something. */
  finish: EmergencyFile;
  /** Finishes it without a word. */
  silent: EmergencyFile;
}

/** Cancels a downtime that is going on, and lets two other people finish it afterwards. */
async function finishTwiceAfterCancelling(world: IntakeWorld): Promise<ILateFinishes> {
  const { nowMs } = world.page.clock;
  const { addDowntime, cancelDowntime, finishDowntime } = EmergencyAction;
  const fields = {
    ...{ name: 'Upgrade', message: 'Planned work.', componentIds: ['webhooks0001'] },
    scheduledFor: new Date(nowMs - minuteMs).toISOString(),
    scheduledUntil: new Date(nowMs + 60 * minuteMs).toISOString(),
  };
  const { incidentId } = await world.write({
    incidentId: null,
    change: { action: addDowntime, fields },
  });
  world.wait(minuteMs);
  const cancel = await world.write({
    incidentId,
    change: { action: cancelDowntime, fields: { message: 'Not today.' } },
  });
  const said = { ...cancel, action: finishDowntime, fields: { message: 'All done.' } } as const;
  const finish = copyFile(said, 'finish000001', minuteMs);
  const silent = copyFile({ ...said, fields: {} }, 'finish000002', 2 * minuteMs);
  await world.putFile(finish, finish.id);
  await world.putFile(silent, silent.id);
  world.wait(10 * minuteMs);
  return { incidentId, finish, silent };
}

/**
 * Defines the tests of files that do not fit, or cannot be read.
 *
 * @param openDatabase - opens a new database.
 */
export function defineConflictTests(openDatabase: OpenDatabase): void {
  it('joins a misfit to the timeline and shows a conflict', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    const { finish, incidentId, silent } = await finishTwiceAfterCancelling(world);

    const { diagnostics } = await world.publish();
    expect(diagnostics.map(({ code, severity }) => [code, severity])).toEqual([
      ['Status/EmergencyTakenIn', 'note'],
      [conflictCode, 'error'],
      [conflictCode, 'error'],
    ]);
    const { state, updates } = await readEvent(world, incidentId);
    expect(state).toBe('cancelled');
    expect(updates).toHaveLength(3);
    expect(updates[0]).toMatchObject({ id: finish.id, state: 'cancelled', text: 'All done.' });
    // The text of the one is public, so its file may go. The other waits, and is not told of again.
    expect(await world.listFileIds()).toEqual([silent.id]);
    expect((await world.publish()).diagnostics).toEqual([]);

    const conflicts = await world.page.services.emergencyConflicts.list();
    expect(conflicts).toMatchObject([
      { id: finish.id, isOnPage: true, thing: { name: 'Upgrade', kind: 'maintenance' } },
      { id: silent.id, isOnPage: false, file: { action: EmergencyAction.finishDowntime } },
    ]);
    expect(conflicts[1]?.reason).toContain('cancelled');
  });

  it('keeps an unreadable file and goes on with the next', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    await world.putFile(errorPage, 'aaaaaaaaaaaa');
    const file = await world.write(openRequest);
    // It speaks of an incident that nobody knows.
    const { change } = say(null, 'Hello.');
    await world.putFile({ ...file, ...change, incidentId: 'nobodyknows1' }, file.id);
    const next = await world.write(openRequest);

    const { diagnostics } = await world.publish();
    expect(diagnostics.filter(({ code }) => code === conflictCode)).toHaveLength(2);
    const states = new Map((await world.readEntries()).map(({ id, state }) => [id, state]));
    expect(states).toEqual(
      new Map([
        ['aaaaaaaaaaaa', 'conflict'],
        [file.id, 'conflict'],
        [next.id, 'takenIn'],
      ]),
    );
    expect(await readEvent(world, next.incidentId)).toMatchObject({ name: 'Webhooks fail' });
    expect(await world.listFileIds()).toEqual(['aaaaaaaaaaaa', file.id].sort());
    const [unreadable] = await world.page.services.emergencyConflicts.list();
    expect(unreadable).toMatchObject({ file: null, text: errorPage });
  });

  it('forgets a conflict once a person has decided, and deletes its file', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    await world.putFile('nonsense', 'aaaaaaaaaaaa');
    await world.publish();
    const { emergencyConflicts } = world.page.services;
    const { change } = toFileRequest({ id: 'decision' });
    await emergencyConflicts.decide(change, 'aaaaaaaaaaaa', ConflictDecision.discard);
    await emergencyConflicts.decide(change, 'aaaaaaaaaaaa', ConflictDecision.discard);
    expect(await emergencyConflicts.list()).toEqual([]);

    await world.publish();
    expect(await world.listFileIds()).toEqual([]);
    expect(await world.readEntries()).toMatchObject([{ state: 'decided' }]);
  });
}
