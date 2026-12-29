import type { IRandom } from '@stainlex/writer-kit';

import { pageWords } from '../constants/page-words.constant.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChange } from '../interfaces/i-change.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IDowntime } from '../interfaces/i-downtime.js';
import type { IDowntimeChange } from '../interfaces/i-downtime-change.js';
import type { IDowntimeFields } from '../interfaces/i-downtime-fields.js';
import type { IDowntimeOpening } from '../interfaces/i-downtime-opening.js';
import type { IDowntimeUpdateFields } from '../interfaces/i-downtime-update-fields.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { mergeFields } from './change-texts.function.js';
import {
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
import { describeNextUpdate } from './incident-update.function.js';
import { readDowntime } from './read-downtime.function.js';
import { assertIdsFree, createStatusId } from './status-id.function.js';

/** An update still to be put into the timeline of a downtime. */
type NewUpdate = IDowntimeUpdateFields & Required<Pick<IDowntimeUpdateFields, 'updateId'>>;

/**
 * Plans, starts, extends, finishes and cancels the downtime of a page (F50, design part 2 §8; SP-52, SP-53, SP-59, SP-60).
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
   * An update with an earlier time is put in its place, such as a start that was written without the admin. A cancellation
   * needs no text: without one, it says that the maintenance was cancelled.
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
    const { pageId } = request.change;
    const change = {
      ...{ action: 'addUpdate', target: { kind: ChangeTargetKind.incident, id: downtimeId } },
      writtenTexts: toDowntimeTexts(fields),
    };
    return this.write(request, change, async (context) => {
      const present = await requireDowntime(context.reader, pageId, downtimeId);
      const updates = await addUpdate(context, request, present, { ...fields, updateId });
      const changed = { ...present, updates };
      const statements = await this.records.planDowntime(context, pageId, changed, present);
      return { statements, replacedTexts: [] };
    });
  }

  /**
   * Changes the downtime itself: its title, its window, its components or what happens by itself. A later end extends it, and
   * the steps of the end move with it.
   *
   * @remarks
   * Once it has begun, only its title, its end and whether it ends by itself can change; once it is over, nothing can.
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
    const { message, displayAt, updateId = createStatusId(this.random), ...parts } = fields;
    const { pageId, actor } = request.change;
    const change = {
      ...{ action: 'change', target: { kind: ChangeTargetKind.incident, id: downtimeId } },
      writtenTexts: toDowntimeTexts(fields),
    };
    return this.write(request, change, async (context) => {
      const present = await requireDowntime(context.reader, pageId, downtimeId);
      assertDowntimeMoveAllowed(actor.kind, present, [present.state, present.state]);
      const presentFields = toDowntimeFields(present);
      const changedFields = mergeFields(presentFields, parts);
      assertDowntimeFields(changedFields);
      assertSettledFieldsKept(present, presentFields, changedFields);
      const changed = { ...present, ...describeDowntimeParts(changedFields) };
      await assertComponentsKnown(context.reader, pageId, changed.components, present.components);
      if (message !== undefined) {
        const update = { message, displayAt, updateId };
        changed.updates = await addUpdate(context, request, present, update);
      }
      return {
        statements: await this.records.planDowntime(context, pageId, changed, present),
        replacedTexts: toReplacedTexts(presentFields, parts),
      };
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
  await assertIdsFree(reader, [fields.updateId]);
  const { update, from } = describeNextUpdate(present, withCancelText(fields), atMs);
  assertDowntimeMoveAllowed(actor.kind, present, [from, update.state]);
  assertUpdateText(update);
  const updates = orderDowntimeUpdates([...present.updates, update], atMs, fields.displayAt);
  assertNextMoveKept(updates, update);
  return updates;
}

/**
 * @returns what a maker says, with a text for a cancellation without one: Statuspage's tools know no such state, so in
 *   `/api/v2` only the last update says it (design part 2 §8.3).
 */
function withCancelText(fields: NewUpdate): NewUpdate {
  const isWithoutText = (fields.message ?? '').trim() === '';
  return fields.state === IncidentState.cancelled && isWithoutText
    ? { ...fields, message: pageWords.events.maintenanceCancelled }
    : fields;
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
