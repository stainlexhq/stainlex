import type { IRandom } from '@stainlex/writer-kit';

import { pageWords } from '../constants/page-words.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChange } from '../interfaces/i-change.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IDecidedUpdate } from '../interfaces/i-decided-update.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeChange } from '../interfaces/i-downtime-change.js';
import type { IDowntimeFields } from '../interfaces/i-downtime-fields.js';
import type { IDowntimeListEntry } from '../interfaces/i-downtime-list-entry.js';
import type { IDowntimeListQuery } from '../interfaces/i-downtime-list-query.js';
import type { IDowntimeOpening } from '../interfaces/i-downtime-opening.js';
import type { IDowntimeUpdateFields } from '../interfaces/i-downtime-update-fields.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import type { IIncidentUpdateEdit } from '../interfaces/i-incident-update-edit.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { mergeFields, toChangeTexts } from './change-texts.function.js';
import {
  assertComponentsPlanned,
  assertDowntimeFields,
  assertSettledFieldsKept,
  describeDowntimeParts,
  toDowntimeFields,
  toDowntimeTexts,
} from './downtime-fields.function.js';
import { assertDowntimeMoveAllowed, assertNextMoveKept } from './downtime-move.function.js';
import { describeNewDowntime, resolveOpeningFields } from './downtime-opening.function.js';
import {
  assertComponentsKnown,
  assertUpdateText,
  orderIncidentUpdates,
} from './incident-check.function.js';
import type { IncidentRecordService } from './incident-record.service.js';
import { toIncidentTexts } from './incident-texts.function.js';
import { applyUpdateEdit, describeNextUpdate } from './incident-update.function.js';
import { assertMomentsInRange } from './moment-range.function.js';
import { readDowntime } from './read-downtime.function.js';
import { readDowntimeList } from './read-downtime-list.function.js';
import { assertIdsFree, createStatusId } from './status-id.function.js';

/**
 * What readers are told when a move has no text. `/api/v2` has no state for a cancelled downtime, so there only this text
 * says it (design part 2 §8.3).
 */
const usualTexts: ReadonlyMap<IncidentState, string> = new Map([
  [IncidentState.inProgress, pageWords.events.maintenanceBegun],
  [IncidentState.completed, pageWords.events.maintenanceFinished],
  [IncidentState.cancelled, pageWords.events.maintenanceCancelled],
]);

/** An update still to be put into the timeline of a downtime. */
type NewUpdate = IDowntimeUpdateFields & Required<Pick<IDowntimeUpdateFields, 'updateId'>>;

/** The same, decided inside the write. */
interface IDecidedNewUpdate extends IDecidedUpdate {
  fields: NewUpdate;
}

/**
 * Plans, starts, extends, finishes, cancels, corrects and deletes the downtime of a page (F50, design part 2 §8; SP-33, SP-34, SP-52, SP-53, SP-59,
 * SP-60).
 *
 * @remarks
 * Which states may follow each other is in `downtimeMoves` and nowhere else. While it is going on, a downtime claims "under
 * maintenance" for its components; when it ends it gives up that claim and no other, so a component that fails for another
 * reason goes on showing so. Maintenance takes nothing off the uptime.
 */
export class DowntimeService {
  /**
   * @param store - reads and writes the page.
   * @param records - turns a downtime as it is to be into statements.
   * @param random - for the ids of downtime and updates.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly records: IncidentRecordService,
    private readonly random: IRandom,
  ) {}

  /**
   * Reads one planned downtime with its timeline, whatever its state.
   *
   * @param pageId - the page.
   * @param downtimeId - the downtime.
   * @returns the downtime; `null` when there is none.
   */
  read(pageId: string, downtimeId: string): Promise<IDowntime | null> {
    return readDowntime(this.store.reader, pageId, downtimeId);
  }

  /**
   * Lists some planned downtime of a page, without the timelines.
   *
   * @param pageId - the page.
   * @param query - which ones, and in which order.
   * @returns the downtime, by its planned start.
   */
  list(pageId: string, query: IDowntimeListQuery): Promise<IDowntimeListEntry[]> {
    return readDowntimeList(this.store.reader, pageId, query);
  }

  /**
   * Plans a downtime, or records one that is going on already.
   *
   * @remarks
   * An overlap with other downtime does not matter here; `DowntimeOverlapService` finds it for the maker to see.
   *
   * @param request - who asks.
   * @param opening - its title, its window, its components and its text.
   * @returns the change as logged; its target is the new downtime.
   * @throws {ChangeRefusedException} when the maker may not open one in this state, or the window, a text, a time or an id
   *   does not fit.
   * @throws {TargetMissingException} when one of the components is not there.
   */
  open(request: IContentRequest, opening: IDowntimeOpening): Promise<IChangeRecord> {
    const id = opening.id ?? createStatusId(this.random);
    const updateId = opening.updateId ?? createStatusId(this.random);
    const { pageId, actor } = request.change;
    // A chosen id must be the same in a repeat; one that is made here never is.
    const target = { kind: ChangeTargetKind.incident, id, isNew: opening.id === undefined };
    const change = { action: 'create', target, writtenTexts: toDowntimeTexts(opening) };
    return this.write(request, change, async (context) => {
      const { reader, atMs } = context;
      assertMomentsInRange(opening);
      await assertIdsFree(reader, [id, updateId]);
      const downtime = describeNewDowntime({ ...opening, id, updateId }, actor.kind, atMs);
      assertDowntimeMoveAllowed(actor.kind, null, [null, downtime.state]);
      assertDowntimeFields(resolveOpeningFields(opening));
      await assertComponentsKnown(reader, pageId, downtime.components, []);
      downtime.updates.forEach(assertUpdateText);
      orderDowntimeUpdates(downtime.updates, atMs, opening.displayAt);
      const statements = await this.records.planDowntime(context, pageId, downtime, null);
      return { statements, replacedTexts: [] };
    });
  }

  /**
   * Adds an update: a new text or a new state. This is how a downtime is started, checked, finished and cancelled.
   *
   * @remarks
   * An update with an earlier time is put in its place, such as a start that was written without the admin; a step of the
   * clock never comes before the last update. A start, an end and a cancellation need no text: without one, a usual sentence
   * says it.
   *
   * @param request - who asks.
   * @param downtimeId - the downtime.
   * @param fields - what the update says; a state left out stays.
   * @returns the change as logged.
   * @throws {ChangeRefusedException} when the move is not in the table, or a text, a time or an id does not fit.
   * @throws {TargetMissingException} when the downtime is not there.
   */
  update(
    request: IContentRequest,
    downtimeId: string,
    fields: IDowntimeUpdateFields,
  ): Promise<IChangeRecord> {
    const updateId = fields.updateId ?? createStatusId(this.random);
    const decided = { fields: { ...fields, updateId }, conditions: [] };
    return this.writeUpdate(request, downtimeId, toDowntimeTexts(fields), () =>
      Promise.resolve(decided),
    );
  }

  /**
   * Moves a downtime to a state, when what it is at that moment asks for it: the step of the clock (F50, design part 2 §8.2).
   *
   * @param request - who asks.
   * @param downtimeId - the downtime.
   * @param state - the state to go to, which the change log names before anything is decided.
   * @param decide - reads what it needs through the write's own reader, and says what the update is; it rejects when the move
   *   is not to be made. It runs again for each attempt.
   * @returns the change as logged.
   * @throws {ChangeRefusedException} when the move is not in the table.
   * @throws {TargetMissingException} when the downtime is not there.
   */
  moveAsDecided(
    request: IContentRequest,
    downtimeId: string,
    state: IncidentState,
    decide: (context: IContentWriteContext) => Promise<IDecidedUpdate>,
  ): Promise<IChangeRecord> {
    const updateId = createStatusId(this.random);
    return this.writeUpdate(request, downtimeId, toDowntimeTexts({ state }), async (context) => {
      const { fields, conditions } = await decide(context);
      return { fields: { ...fields, state, updateId }, conditions };
    });
  }

  /**
   * Changes the downtime itself: its title, its window, its components or what happens by itself. A later end extends it, and
   * the steps of the end move with it.
   *
   * @remarks
   * Once it has begun, only its title and what concerns its end can change; once it is over, nothing can.
   *
   * @param request - who asks.
   * @param downtimeId - the downtime.
   * @param fields - what is to change; a field left out stays. A message is added as an update, for readers to see.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when it is over, or has begun and something settled was to change, or a field does not
   *   fit.
   * @throws {TargetMissingException} when the downtime or one of the components is not there.
   */
  change(
    request: IContentRequest,
    downtimeId: string,
    fields: IDowntimeChange,
  ): Promise<IChangeRecord> {
    const { message, state, displayAt, isTellingWanted, updateId, ...others } = fields;
    const { metadataJson, spokenOfIds = [], ...parts } = others;
    const said = { message, state, displayAt, isTellingWanted };
    const newUpdateId = updateId ?? createStatusId(this.random);
    const { pageId, actor } = request.change;
    const change = {
      ...{ action: 'change', target: { kind: ChangeTargetKind.incident, id: downtimeId } },
      writtenTexts: toDowntimeTexts(fields),
    };
    return this.write(request, change, async (context) => {
      const present = await requireDowntime(context.reader, pageId, downtimeId);
      assertDowntimeMoveAllowed(actor.kind, present, [present.state, present.state]);
      const { scheduledFor, scheduledUntil } = parts;
      assertMomentsInRange({ scheduledFor, scheduledUntil });
      const presentFields = toDowntimeFields(present);
      const changedFields = mergeFields(presentFields, parts);
      assertDowntimeFields(changedFields);
      assertComponentsPlanned(changedFields, spokenOfIds);
      assertSettledFieldsKept(present, presentFields, changedFields);
      const changed = {
        ...{ ...present, ...describeDowntimeParts(changedFields) },
        metadataJson: metadataJson === undefined ? present.metadataJson : metadataJson,
      };
      await assertComponentsKnown(context.reader, pageId, changed.components, present.components);
      if (message !== undefined || (state ?? present.state) !== present.state) {
        const update = { ...said, updateId: newUpdateId };
        changed.updates = await addUpdate(context, request, present, update);
      }
      return {
        statements: await this.records.planDowntime(context, pageId, changed, present),
        replacedTexts: [
          ...toReplacedTexts(presentFields, parts),
          ...toChangeTexts(present, { metadataJson }),
        ],
      };
    });
  }

  /**
   * Corrects the text or the time of an update, also when the downtime is over. The page then marks it "edited", and the
   * change log keeps the old text.
   *
   * @param request - who asks.
   * @param downtimeId - the downtime.
   * @param updateId - the update.
   * @param edit - its new text or time; what is left out stays.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when there is no such update, the text does not fit, or the time is still to come or
   *   would change the order of the updates.
   * @throws {TargetMissingException} when the downtime is not there.
   */
  editUpdate(
    request: IContentRequest,
    downtimeId: string,
    updateId: string,
    edit: Partial<IIncidentUpdateEdit>,
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    const change = {
      ...{ action: 'editUpdate', target: { kind: ChangeTargetKind.incident, id: downtimeId } },
      writtenTexts: toIncidentTexts({ updateId, ...edit }),
    };
    return this.write(request, change, async (context) => {
      const { reader, atMs } = context;
      const present = await requireDowntime(reader, pageId, downtimeId);
      assertMomentsInRange({ displayAt: edit.displayAt });
      const { updates, replaced } = applyUpdateEdit(present.updates, updateId, edit, atMs);
      updates.forEach(assertUpdateText);
      const changed = { ...present, updates: orderDowntimeUpdates(updates, atMs, edit.displayAt) };
      const statements = await this.records.planDowntime(context, pageId, changed, present);
      return { statements, replacedTexts: toIncidentTexts(replaced) };
    });
  }

  /**
   * Deletes a downtime with its updates. The change log keeps every text, and what its components showed stays on record, as
   * with an incident.
   *
   * @param request - who asks.
   * @param downtimeId - the downtime.
   * @returns the change as logged, with the downtime's texts, its oldest update first.
   * @throws {TargetMissingException} when the downtime is not there.
   */
  delete(request: IContentRequest, downtimeId: string): Promise<IChangeRecord> {
    const { pageId } = request.change;
    const target = { kind: ChangeTargetKind.incident, id: downtimeId };
    const change = { action: 'delete', target, writtenTexts: [] };
    return this.write(request, change, async (context) => {
      const present = await requireDowntime(context.reader, pageId, downtimeId);
      const { scheduledFor, scheduledUntil } = present;
      const windowTexts = toDowntimeTexts({ scheduledFor, scheduledUntil });
      return this.records.planDeletion(context, pageId, present, windowTexts);
    });
  }

  /** Writes an update that is worked out inside the write. */
  private writeUpdate(
    request: IContentRequest,
    downtimeId: string,
    writtenTexts: readonly IChangeText[],
    decide: (context: IContentWriteContext) => Promise<IDecidedNewUpdate>,
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    const target = { kind: ChangeTargetKind.incident, id: downtimeId };
    return this.write(request, { action: 'addUpdate', target, writtenTexts }, async (context) => {
      const { fields, conditions } = await decide(context);
      const present = await requireDowntime(context.reader, pageId, downtimeId);
      const updates = await addUpdate(context, request, present, fields);
      const changed = { ...present, updates };
      const statements = await this.records.planDowntime(context, pageId, changed, present);
      return { statements, replacedTexts: [], conditions };
    });
  }

  /** Makes a content write for a request. */
  private write(
    { seenRevision, change }: IContentRequest,
    work: Pick<IChange, 'action' | 'target' | 'writtenTexts'>,
    plan: IContentWrite['plan'],
  ): Promise<IChangeRecord> {
    return this.store.contentWrites.write({ seenRevision, change: { ...change, ...work }, plan });
  }
}

/** @returns the updates of a downtime with a new one in its place; throws when it does not fit there. */
async function addUpdate(
  { reader, atMs }: IContentWriteContext,
  { change: { actor } }: IContentRequest,
  present: IDowntime,
  fields: NewUpdate,
): Promise<IIncidentUpdate[]> {
  assertMomentsInRange({ displayAt: fields.displayAt });
  await assertIdsFree(reader, [fields.updateId]);
  const fitting = withFittingTime(actor.kind, present, fields);
  const { update: described, from } = describeNextUpdate(present, fitting, atMs);
  const update = withUsualText(described, from);
  assertDowntimeMoveAllowed(actor.kind, present, [from, update.state]);
  assertUpdateText(update);
  const updates = orderDowntimeUpdates([...present.updates, update], atMs, fields.displayAt);
  assertNextMoveKept(updates, update);
  return updates;
}

/**
 * @returns what a maker says. A late step of the clock, dated before something that was said since, takes the time of that:
 *   the clock can choose no other, and must not be stuck.
 */
function withFittingTime(maker: ChangeActorKind, present: IDowntime, fields: NewUpdate): NewUpdate {
  const lastTime = present.updates.at(-1)?.displayAt;
  const { displayAt } = fields;
  const isTooEarly = displayAt !== undefined && lastTime !== undefined && displayAt < lastTime;
  return maker === ChangeActorKind.clock && isTooEarly
    ? { ...fields, displayAt: lastTime }
    : fields;
}

/** @returns the update, with the usual sentence when it moves the downtime and its maker wrote none: one tap is enough. */
function withUsualText(update: IIncidentUpdate, from: IncidentState): IIncidentUpdate {
  if (update.body.trim() !== '' || update.state === from) return update;
  return { ...update, body: usualTexts.get(update.state) ?? '' };
}

/** @returns the updates in the order of their times; throws when the new one is still to come. */
function orderDowntimeUpdates(
  updates: readonly IIncidentUpdate[],
  atMs: number,
  newTime: number | undefined,
): IIncidentUpdate[] {
  // Its updates begin when it is planned, long before it starts, so its start does not bound them.
  return orderIncidentUpdates({ startedAt: -Infinity, updates }, atMs, [newTime]);
}

/** @returns the old values of what a change sets. */
function toReplacedTexts(
  present: IDowntimeFields,
  changed: Partial<IDowntimeFields>,
): IChangeText[] {
  const setNames = new Set(toDowntimeTexts(changed).map(({ name }) => name));
  return toDowntimeTexts(present).filter(({ name }) => setNames.has(name));
}

/** @returns the downtime; throws when the page has none with this id. */
async function requireDowntime(
  reader: IStatusReader,
  pageId: string,
  downtimeId: string,
): Promise<IDowntime> {
  const downtime = await readDowntime(reader, pageId, downtimeId);
  if (downtime === null) throw new TargetMissingException(ChangeTargetKind.incident);
  return downtime;
}
