import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import {
  minuteMs,
  openRequest,
  readEvent,
  type OpenDatabase,
} from './emergency-intake-requests.spec-support.js';
import { IntakeWorld } from './emergency-intake-world.spec-support.js';
import { type IStop, ProcessSwitch } from './process-switch.spec-support.js';

/** What a pass was stopped in, and what it said. */
interface IStoppedIntake {
  world: IntakeWorld;
  file: EmergencyFile;
  /** What readers saw of the incident before the admin was back. */
  before: ISiteEvent;
  /** The codes of what the passes reported. */
  codes: readonly string[];
  isStopped: boolean;
}

/** Lets the admin come back, die at one write, and come back twice more. */
async function stopIntake(openDatabase: OpenDatabase, stop: IStop): Promise<IStoppedIntake> {
  const world = await IntakeWorld.open(await openDatabase());
  const file = await world.write(openRequest);
  const before = await readEvent(world, file.incidentId);
  const processSwitch = new ProcessSwitch(stop);
  const codes: string[] = [];
  for (const pass of [world.buildPass(processSwitch), world.buildPass(), world.buildPass()]) {
    world.wait(10 * minuteMs);
    try {
      codes.push(...(await pass.publish()).diagnostics.map(({ code }) => code));
    } catch (error) {
      if (!processSwitch.isStopped) throw error;
    }
  }
  return { world, file, before, codes, isStopped: processSwitch.isStopped };
}

/** Expects that the database has the file once, and readers what they had: its id, its address, its update, its times. */
async function expectTakenInOnce({ before, file, world }: IStoppedIntake): Promise<void> {
  expect(await readEvent(world, file.incidentId)).toEqual(before);
  expect(await world.readEntries()).toEqual([{ id: file.id, state: 'takenIn', reason: null }]);
  const target = { kind: ChangeTargetKind.incident, id: file.incidentId ?? '' };
  const { changeLog } = world.page.services;
  expect(await changeLog.readChangesSince({ pageId: 'page', target }, 0)).toMatchObject([
    { id: file.id, action: 'create', actor: { kind: ChangeActorKind.emergency, id: null } },
  ]);
  expect(await world.listFileIds()).toEqual([]);
}

/**
 * Defines the tests of a process that is stopped, or slow.
 *
 * @param openDatabase - opens a new database.
 */
export function defineStopTests(openDatabase: OpenDatabase): void {
  it('takes a file in once when stopped after every step', async () => {
    for (const isWritten of [false, true]) {
      let atWrite = 0;
      let isStopped = true;
      while (isStopped) {
        atWrite += 1;
        const intake = await stopIntake(openDatabase, { atWrite, isWritten });
        await expectTakenInOnce(intake);
        ({ isStopped } = intake);
        if (!isStopped) expect(intake.codes).toEqual(['Status/EmergencyTakenIn']);
      }
      expect(atWrite).toBeGreaterThan(8);
    }
  });

  it('leaves the model of a slow laptop alone for a day', async () => {
    const world = await IntakeWorld.open(await openDatabase());
    // Its file, its number and its model are written, and nothing more.
    const processSwitch = new ProcessSwitch({ atWrite: 5, isWritten: false });
    const laptop = world.createLaptop(processSwitch.wrapTarget(world.target));
    const { failure } = await laptop.write(openRequest);
    expect(failure).not.toBeNull();
    const strayKey = processSwitch.writtenKeys.find((key) => key.startsWith('site/')) ?? '';

    world.wait(23 * 60 * minuteMs);
    await world.publish();
    expect(await world.target.read(strayKey)).not.toBeNull();
    world.wait(61 * minuteMs);
    await world.publish();
    expect(await world.target.read(strayKey)).toBeNull();
  });
}
