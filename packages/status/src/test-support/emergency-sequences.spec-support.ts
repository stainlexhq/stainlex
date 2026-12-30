import { DomainException } from '@stainlex/diagnostics';
import { expect } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { EmergencyChange, EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IEmergencyMergeSource } from '../interfaces/i-emergency-merge.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { orderEmergencyFiles } from '../services/emergency-fields.function.js';
import { EmergencyFileService } from '../services/emergency-file.service.js';
import type { IncidentService } from '../services/incident.service.js';
import { createEmergencyMerge } from '../status-emergency.module.js';
import {
  emergencyValidators,
  type IAdminPage,
  openAdminPage,
  pageComponentIds,
  readAdminModel,
  takeIn,
  toFileRequest,
} from './emergency-page.spec-support.js';
import { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import { requestAs } from './status-incidents-fixture.spec-support.js';
import { CountingRandom, SettableClock } from './status-store-fixture.spec-support.js';

const minuteMs = 60_000;
const openStates = [
  IncidentState.investigating,
  IncidentState.identified,
  IncidentState.monitoring,
];
/** What an incident says; "under maintenance" is left out, so that an impact of maintenance is always one set by hand. */
const incidentStatuses = Object.values(ComponentStatus).filter(
  (status) => status !== ComponentStatus.underMaintenance,
);
/** How far the clocks of the laptops are from the right time. */
const clockErrorsMs = [0, 0, 0, 1, 400, -400, -5 * minuteMs];

/** What one random sequence ended with. */
interface ISequenceEnd {
  /** How many files were written. */
  fileCount: number;
  /** Whether the admin could take in all of them, so that the two pages were compared. */
  isCompared: boolean;
}

/** Makes random choices that are the same in every run. */
export class Dice {
  private readonly random: CountingRandom;

  constructor(seed: number) {
    this.random = new CountingRandom(seed * 7919 + 1);
  }

  pick<TItem>(items: readonly TItem[]): TItem {
    // The index is always one of the list, whose items may be `undefined`.
    return items[Math.floor(this.random.nextFloat() * items.length)] as TItem;
  }

  shuffle<TItem>(items: readonly TItem[]): TItem[] {
    return items
      .map((item) => ({ item, place: this.random.nextFloat() }))
      .sort((one, other) => one.place - other.place)
      .map(({ item }) => item);
  }
}

/** Writes files as several people with laptops do, none of whom has always seen what the others wrote. */
class RandomLaptops {
  readonly files: EmergencyFile[] = [];

  private readonly merges = createEmergencyMerge({ clock: new SettableClock() });

  private readonly fileService: EmergencyFileService;

  constructor(
    private readonly model: ISiteModel,
    private readonly dice: Dice,
    seed: number,
  ) {
    this.fileService = new EmergencyFileService(
      ...([new InMemoryPublishTarget(), emergencyValidators.emergencyFile] as const),
      ...([
        { clock: new SettableClock(), random: new CountingRandom(seed + 100) },
        '9.9.9',
      ] as const),
    );
  }

  /** Lets them write one after the other. @returns the time after that. */
  writeAll(startedAtMs: number): number {
    let nowMs = startedAtMs;
    for (let step = 0; step < 9; step += 1) {
      this.write(nowMs);
      nowMs += this.dice.pick([0, 0, 1, 300, minuteMs]);
    }
    return nowMs;
  }

  /** Lets one of them write a file, if the change fits the page they see. */
  private write(nowMs: number): void {
    const seenFiles = this.files.slice(0, this.files.length - this.dice.pick([0, 0, 1, 2, 3]));
    const files = orderEmergencyFiles(seenFiles);
    const seen = { files, model: this.model, storedIds: files.map(({ id }) => id), nowMs };
    const view = this.merges.merge(seen).model;
    const request = this.chooseChange(view, nowMs);
    const file = this.fileService.createFile(
      ...([request, { files, model: this.model }, nowMs + this.dice.pick(clockErrorsMs)] as const),
    );
    const { refusals } = this.merges.merge({
      ...{ ...seen, files: [...files, file], storedIds: [...seen.storedIds, file.id] },
    });
    if (!refusals.has(file.id)) this.files.push(file);
  }

  /** Chooses something to do with the page one of them sees. */
  private chooseChange(
    view: ISiteModel,
    nowMs: number,
  ): { change: EmergencyChange; incidentId: string | null } {
    const event = this.dice.pick([...view.events.slice(0, 4), undefined]);
    if (event === undefined) return { change: this.chooseOpening(nowMs), incidentId: null };
    const change =
      event.kind === EventKind.incident ? this.chooseUpdate(event) : this.chooseDowntimeStep(nowMs);
    return { change, incidentId: event.id };
  }

  private chooseOpening(nowMs: number): EmergencyChange {
    const componentId = this.dice.pick(pageComponentIds);
    const { pick } = { pick: this.dice.pick.bind(this.dice) };
    const startMs = nowMs + pick([-10, 0, 10, 60]) * minuteMs;
    return pick<EmergencyChange>([
      {
        action: EmergencyAction.openIncident,
        fields: {
          ...{ name: 'Outage', state: pick(openStates), message: 'It is down.' },
          components: this.chooseClaims(),
          startedAt: pick([undefined, new Date(nowMs - 30 * minuteMs).toISOString()]),
        },
      },
      {
        action: EmergencyAction.addDowntime,
        fields: {
          ...{ name: 'Upgrade', message: 'Planned work.', componentIds: [componentId] },
          scheduledFor: new Date(startMs).toISOString(),
          scheduledUntil: new Date(startMs + 60 * minuteMs).toISOString(),
        },
      },
      {
        action: EmergencyAction.setComponent,
        fields: { componentId, status: pick(Object.values(ComponentStatus)) },
      },
    ]);
  }

  private chooseUpdate({ state }: ISiteEvent): EmergencyChange {
    const message = 'More is known.';
    const isOver = String(state) === String(IncidentState.resolved);
    return this.dice.pick<EmergencyChange>([
      { action: EmergencyAction.resolve, fields: { message } },
      { action: EmergencyAction.addUpdate, fields: { message } },
      {
        action: EmergencyAction.addUpdate,
        fields: {
          message,
          ...(isOver ? {} : { components: this.chooseClaims(), state: this.dice.pick(openStates) }),
        },
      },
    ]);
  }

  private chooseDowntimeStep(nowMs: number): EmergencyChange {
    const { changeDowntime, startDowntime, finishDowntime, cancelDowntime } = EmergencyAction;
    const fields = this.dice.pick([{}, { message: 'More is known.' }]);
    return this.dice.pick<EmergencyChange>([
      { action: startDowntime, fields },
      { action: finishDowntime, fields },
      { action: cancelDowntime, fields },
      {
        action: changeDowntime,
        fields: {
          ...fields,
          scheduledUntil: new Date(nowMs + this.dice.pick([90, 120]) * minuteMs).toISOString(),
        },
      },
    ]);
  }

  private chooseClaims(): IClaimedStatus[] {
    return this.dice
      .shuffle(pageComponentIds)
      .slice(0, this.dice.pick([0, 1, 1, 2]))
      .map((id) => ({ id, status: this.dice.pick(incidentStatuses) }));
  }
}

/** Fills the page in the admin, as on the days before it broke. */
async function makeHistory({ clock, services }: IAdminPage, dice: Dice): Promise<void> {
  for (const id of ['history00000', 'history00001', 'history00002']) {
    clock.nowMs += dice.pick([1, 30, 3000]) * minuteMs;
    for (const step of listHistorySteps(services.incidents, dice, id)) {
      await step().catch(ignoreRefusal);
      clock.nowMs += minuteMs;
    }
  }
  const byHand = { ownStatus: dice.pick(Object.values(ComponentStatus)) };
  await services.components.change(toFileRequest({ id: 'byhand' }), 'webhooks0001', byHand);
  clock.nowMs += minuteMs;
}

/** @returns the life of one incident in the admin: it is opened, perhaps judged by hand, resolved and reopened. */
function listHistorySteps(
  incidents: IncidentService,
  dice: Dice,
  id: string,
): Array<() => Promise<unknown>> {
  const say = (): IClaimedStatus[] => [
    { id: dice.pick(pageComponentIds), status: dice.pick(incidentStatuses) },
  ];
  const name = (step: string): IContentRequest => requestAs('member', `${id}${step}`);
  const opening = { id, state: dice.pick(openStates), name: 'Earlier', message: 'It began.' };
  const impactOverride = IncidentImpact.maintenance;
  const end = { state: IncidentState.resolved, message: 'Over.' };
  const again = { state: IncidentState.investigating, message: 'Again.' };
  const steps: ReadonlyArray<readonly [boolean, () => Promise<unknown>]> = [
    [true, (): Promise<unknown> => incidents.open(name('open'), { ...opening, components: say() })],
    [
      dice.pick([true, false, false]),
      (): Promise<unknown> => incidents.change(name('impact'), id, { impactOverride }),
    ],
    [dice.pick([true, false]), (): Promise<unknown> => incidents.update(name('end'), id, end)],
    [
      dice.pick([true, false, false]),
      (): Promise<unknown> =>
        incidents.update(name('again'), id, { ...again, components: dice.pick([[], say()]) }),
    ],
  ];
  return steps.filter(([isTaken]) => isTaken).map(([, step]) => step);
}

/** Lets a change that does not fit be skipped. */
function ignoreRefusal(error: unknown): void {
  if (!(error instanceof DomainException)) throw error;
}

/**
 * Leaves out the past of a component whose status by hand was not "operational" and was then set anew. The page tells the
 * present one only, so a file that takes a claim away from before that moment cannot know what was under it. And leaves out
 * when an event was last changed: a change that a late file has undone was one, too.
 */
export function forgetOverwritten(
  model: ISiteModel,
  { files, model: published }: Pick<IEmergencyMergeSource, 'files' | 'model'>,
): ISiteModel {
  const setIds = files.flatMap(({ fields }) =>
    'componentId' in fields ? [fields.componentId] : [],
  );
  const forgottenIds = published.components
    .filter(({ id, ownStatus }) => setIds.includes(id) && ownStatus !== ComponentStatus.operational)
    .map(({ id }) => id);
  const components = model.components.map((component) =>
    forgottenIds.includes(component.id) ? { ...component, uptime: null } : component,
  );
  const events = model.events.map((event) => ({ ...event, updatedAtMs: 0 }));
  return { ...model, components, events };
}

/** Leaves out the spans that took no time, which the database has when two changes fall into one millisecond. */
export function dropMoments(model: ISiteModel): ISiteModel {
  const components = model.components.map((component) => {
    if (component.uptime === null) return component;
    const spans = component.uptime.spans.filter((span) => span.startedAtMs !== span.endedAtMs);
    return { ...component, uptime: { ...component.uptime, spans } };
  });
  return { ...model, components };
}

/**
 * Compares the page of the command lines with that of the admin after one random sequence of changes, and checks that it
 * makes no difference in which order the files reach the page.
 *
 * @param database - a new database.
 * @param seed - the sequence.
 * @returns what there was to compare.
 */
export async function comparePages(database: IStatusDatabase, seed: number): Promise<ISequenceEnd> {
  const dice = new Dice(seed);
  const page = await openAdminPage(database);
  const source = await writeSequence(page, dice, seed);
  const { files, storedIds } = source;
  const { model: whole } = createEmergencyMerge(page).merge(source);

  const oneByOne = mergeOneByOne({ ...source, files: dice.shuffle(files) });
  const [arrived, wanted] = [oneByOne, whole].map((one) => forgetOverwritten(one, source));
  expect(arrived, `sequence ${String(seed)}, one by one`).toEqual(wanted);
  const isCompared = await takeAllIn(page, files);
  if (isCompared) {
    page.clock.nowMs = source.nowMs;
    const admin = dropMoments(await readAdminModel(page, storedIds));
    expect(whole, `sequence ${String(seed)}, against the admin`).toEqual(admin);
  }
  return { fileCount: files.length, isCompared };
}

/** Publishes a page with a history, and lets the laptops write. @returns what there is ten minutes later. */
export async function writeSequence(
  page: IAdminPage,
  dice: Dice,
  seed: number,
): Promise<IEmergencyMergeSource> {
  page.clock.nowMs += dice.pick([1, 100]) * 1440 * minuteMs;
  await makeHistory(page, dice);
  const model = await readAdminModel(page);
  const laptops = new RandomLaptops(model, dice, seed);
  const nowMs = laptops.writeAll(page.clock.nowMs + dice.pick([1, 1400]) * minuteMs);
  const { files } = laptops;
  return { model, files, storedIds: files.map(({ id }) => id), nowMs: nowMs + 10 * minuteMs };
}

/** Adds one file after the other, as if each had been published before the next one was seen. */
function mergeOneByOne(source: IEmergencyMergeSource): ISiteModel {
  const merges = createEmergencyMerge({ clock: new SettableClock() });
  let { model } = source;
  source.files.forEach((_, place) => {
    model = merges.merge({ ...source, model, files: source.files.slice(0, place + 1) }).model;
  });
  return model;
}

/** Takes the files into the database. @returns whether all of them could be. */
async function takeAllIn(page: IAdminPage, files: readonly EmergencyFile[]): Promise<boolean> {
  for (const file of orderEmergencyFiles(files)) {
    if (!(await takeIn(page, file))) return false;
  }
  return true;
}
