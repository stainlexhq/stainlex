import { DomainException } from '@stainlex/diagnostics';
import { expect } from 'vitest';

import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IEmergencyMergeSource } from '../interfaces/i-emergency-merge.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { resolvePublishHeaders } from '../services/publish-headers.function.js';
import { createEmergencyMerge } from '../status-emergency.module.js';
import { createEmergencyIntake } from '../status-intake.module.js';
import { createStatusStore } from '../status-store.module.js';
import {
  emergencyValidators,
  type IAdminPage,
  openAdminPage,
  readAdminModel,
} from './emergency-page.spec-support.js';
import {
  Dice,
  dropMoments,
  forgetOverwritten,
  writeSequence,
} from './emergency-sequences.spec-support.js';
import { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import { ProcessSwitch } from './process-switch.spec-support.js';
import { toBody } from './publish-pass-fixture.spec-support.js';
import { requestAs } from './status-incidents-fixture.spec-support.js';
import { CountingRandom } from './status-store-fixture.spec-support.js';

/** What one random sequence went through. */
export interface IIntakeEnd {
  /** How many files there were. */
  fileCount: number;
  /** How many processes were killed on the way. */
  deathCount: number;
  /** How many changes the admin made in between. */
  editCount: number;
}

/** A row of `emergencyEntry`. */
interface IEntryStateRow {
  id: string;
}

/** An admin that is killed after every few writes, and takes in the files of a store in memory. */
class MortalAdmin {
  readonly end: IIntakeEnd = { fileCount: 0, deathCount: 0, editCount: 0 };

  private readonly target = new InMemoryPublishTarget();

  private readonly fileIds: string[] = [];

  private processCount = 0;

  constructor(
    private readonly page: IAdminPage,
    private readonly dice: Dice,
    private readonly seed: number,
  ) {}

  /** Lets files arrive in some groups, and takes in each group, however many processes that takes. */
  async receive(files: readonly EmergencyFile[]): Promise<void> {
    let rest = files;
    while (rest.length > 0) {
      const group = rest.slice(0, this.dice.pick([1, 2, 4, 9]));
      rest = rest.slice(group.length);
      for (const file of group) await this.store(file);
      while (!(await this.runProcess())) this.end.deathCount += 1;
    }
  }

  /** Lets a person change what is there: they correct a text, and say something more. */
  async edit(model: ISiteModel): Promise<void> {
    const event = this.dice.pick(model.events);
    const update = this.dice.pick(event.updates);
    const { downtimes, incidents } = this.page.services;
    const service = event.kind === EventKind.incident ? incidents : downtimes;
    const name = String(this.end.editCount);
    const steps = [
      (): Promise<unknown> =>
        service.editUpdate(requestAs('member', `correct${name}`), event.id, update.id, {
          message: 'As it should have been said.',
        }),
      (): Promise<unknown> =>
        service.update(requestAs('member', `say${name}`), event.id, { message: 'From the admin.' }),
      (): Promise<unknown> =>
        service.update(requestAs('member', `end${name}`), event.id, {
          message: 'Over, says the admin.',
          state:
            event.kind === EventKind.incident ? IncidentState.resolved : IncidentState.cancelled,
        }),
    ];
    for (const step of this.dice.shuffle(steps).slice(0, 2)) {
      this.page.clock.nowMs += 1;
      try {
        await step();
        this.end.editCount += 1;
      } catch (error) {
        if (!(error instanceof DomainException)) throw error;
      }
    }
  }

  private async store(file: EmergencyFile): Promise<void> {
    const key = `emergency/${file.id}.json`;
    await this.target.write(key, toBody(JSON.stringify(file)), resolvePublishHeaders(key));
    this.fileIds.push(file.id);
    this.end.fileCount += 1;
  }

  /** @returns whether the process got to its end. */
  private async runProcess(): Promise<boolean> {
    this.processCount += 1;
    const processSwitch = new ProcessSwitch({
      atWrite: this.dice.pick([1, 2, 3]),
      isWritten: this.dice.pick([true, true, false]),
    });
    const { clock, database } = this.page;
    const parts = { clock, random: new CountingRandom(this.seed * 1000 + this.processCount) };
    const intake = createEmergencyIntake(
      {
        store: createStatusStore(processSwitch.wrapDatabase(database), parts),
        target: this.target,
        settings: { pageId: 'page', publicUrl: 'https://status.example.com', generator: '9.9.9' },
        isEmergencyFile: emergencyValidators.emergencyFile,
      },
      parts,
    );
    try {
      await intake.takeIn('page', { emergencyFileIds: this.fileIds, files: new Map() });
      return true;
    } catch (error) {
      if (!processSwitch.isStopped) throw error;
      return false;
    }
  }
}

/** Compares the page of the database with the one the command lines draw from the same files. */
async function expectSamePage(
  page: IAdminPage,
  source: IEmergencyMergeSource,
  place: string,
): Promise<void> {
  // Whoever changed something after that is later.
  const nowMs = Math.max(source.nowMs, page.clock.nowMs);
  const merged = createEmergencyMerge(page).merge({ ...source, nowMs });
  page.clock.nowMs = nowMs;
  const admin = await readAdminModel(page, source.storedIds);
  const [arrived, wanted] = [dropMoments(admin), dropMoments(merged.model)].map((model) => ({
    ...forgetOverwritten(model, source),
    // The database says when it took the files in.
    changedAtMs: 0,
  }));
  expect(arrived, place).toEqual(wanted);
  const waiting = await page.store.reader.readAll<IEntryStateRow>({
    sql: "SELECT id FROM emergencyEntry WHERE state = 'conflict' ORDER BY id",
    values: [],
  });
  // The published model does not say of a file it holds that it did not fit.
  const known = new Set(source.model.emergencyIds);
  const newIds = waiting.map(({ id }) => id).filter((id) => !known.has(id));
  const refusedIds = [...merged.refusals.keys()].filter((id) => !known.has(id));
  expect(newIds, place).toEqual(refusedIds.sort());
}

/** @returns the files that come at once, and those that come late. */
function holdBack(
  files: readonly EmergencyFile[],
  lateCount: number,
): [EmergencyFile[], EmergencyFile[]] {
  return [files.slice(lateCount), files.slice(0, lateCount)];
}

/**
 * Takes a random sequence of files into the database, in any order, with a process that dies after every few writes and an
 * admin who changes the same incidents in between, and compares the page each time with the merge of the command lines.
 *
 * @param database - a new database.
 * @param seed - the sequence.
 * @returns what it went through.
 */
export async function compareIntake(database: IStatusDatabase, seed: number): Promise<IIntakeEnd> {
  const dice = new Dice(seed);
  const page = await openAdminPage(database);
  const source = await writeSequence(page, dice, seed);
  const [early, late] = holdBack(dice.shuffle(source.files), dice.pick([0, 1, 3]));
  const storedIds = early.map(({ id }) => id);
  const admin = new MortalAdmin(page, dice, seed);

  // The server's clock may be behind some of the files.
  page.clock.nowMs = dice.pick([source.nowMs, page.clock.nowMs + 60_000]);
  await admin.receive(early);
  await expectSamePage(page, { ...source, files: early, storedIds }, `${String(seed)}, first`);

  await admin.edit(await readAdminModel(page, storedIds));
  // What the admin published before the late files came.
  const edited = { ...source, model: await readAdminModel(page, storedIds) };
  await admin.receive(late);
  await expectSamePage(page, edited, `${String(seed)}, late files`);
  return admin.end;
}
