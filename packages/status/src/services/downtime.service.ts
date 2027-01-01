import type { IRandom } from '@stainlex/writer-kit';

import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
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
import type { IIncidentUpdateEdit } from '../interfaces/i-incident-update-edit.js';
import type { INoticeCause } from '../interfaces/i-notice-cause.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { toChangeTexts } from './change-texts.function.js';
import {
  assertComponentsPlanned,
  assertDowntimeFields,
  toDowntimeFields,
  toDowntimeTexts,
} from './downtime-fields.function.js';
import { assertDowntimeMoveAllowed } from './downtime-move.function.js';
import { describeNewDowntime, resolveOpeningFields } from './downtime-opening.function.js';
import {
  addDowntimeUpdate,
  describeChangedDowntime,
  type NewDowntimeUpdate,
  orderDowntimeUpdates,
} from './downtime-update.function.js';
import { assertComponentsKnown, assertUpdateText } from './incident-check.function.js';
import type { IncidentRecordService } from './incident-record.service.js';
import { toIncidentTexts } from './incident-texts.function.js';
import { applyUpdateEdit } from './incident-update.function.js';
import { assertMomentsInRange } from './moment-range.function.js';
import type { NoticeService } from './notice.service.js';
import { readDowntime } from './read-downtime.function.js';
import { readDowntimeList } from './read-downtime-list.function.js';
import { assertIdsFree, createStatusId } from './status-id.function.js';

/** An update that is decided inside its write. */
interface IDecidedNewUpdate extends IDecidedUpdate {
  fields: NewDowntimeUpdate;
}

/** A downtime before and after a change of its fields. */
interface IChangedDowntime {
  present: IDowntime;
  changed: IDowntime;
  /** Whether people are to be told; they are when its maker does not say. */
  isTellingWanted: boolean | undefined;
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
   * @param notices - writes down what people are to be told.
   * @param random - for the ids of downtime and updates.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly records: IncidentRecordService,
    private readonly notices: NoticeService,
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
      const notices = this.notices.planUpdateNotice({ maker: actor.kind, updateId, atMs });
      return { statements: [...statements, ...notices], replacedTexts: [] };
    });
  }

  /**
   * Adds an update: a new text or a new state. This is how a downtime is started, checked, finished and cancelled.
   *
   * @remarks
   * An update with an earlier time is put in its place, such as a start that was written without the admin; a step of the
   * clock never comes before the last update. A start, a check, an end and a cancellation need no text: without one, a usual sentence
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
      const changed = {
        ...describeChangedDowntime(actor.kind, present, parts),
        metadataJson: metadataJson === undefined ? present.metadataJson : metadataJson,
      };
      assertComponentsPlanned(toDowntimeFields(changed), spokenOfIds);
      await assertComponentsKnown(context.reader, pageId, changed.components, present.components);
      if (message !== undefined || (state ?? present.state) !== present.state) {
        await assertIdsFree(context.reader, [newUpdateId]);
        const update = { ...said, updateId: newUpdateId };
        changed.updates = addDowntimeUpdate(actor.kind, present, update, context.atMs);
      }
      return {
        statements: [
          ...(await this.records.planDowntime(context, pageId, changed, present)),
          ...this.planChangeNotice(
            { maker: actor.kind, updateId: newUpdateId, atMs: context.atMs },
            { present, changed, isTellingWanted },
          ),
        ],
        replacedTexts: [
          ...toReplacedTexts(toDowntimeFields(present), parts),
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
    const { pageId, actor } = request.change;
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
      const cause = { maker: actor.kind, updateId, atMs };
      const notices = this.notices.planEditedNotice(cause, edit, replaced);
      return {
        statements: [...statements, ...notices],
        replacedTexts: toIncidentTexts(replaced),
      };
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

  /** @returns the statements that write down whom a change of a downtime concerns: with its update, or with the newest one. */
  private planChangeNotice(
    cause: INoticeCause,
    { present, changed, isTellingWanted = true }: IChangedDowntime,
  ): IStatusStatement[] {
    const formerComponentIds = present.components.map(({ id }) => id);
    if (changed.updates !== present.updates) {
      return this.notices.planUpdateNotice({ ...cause, formerComponentIds });
    }
    const isSpreading = changed.components.some(({ id }) => !formerComponentIds.includes(id));
    if (!isSpreading || !isTellingWanted) return [];
    return this.notices.planSpreadNotice({ ...cause, incidentId: present.id, formerComponentIds });
  }

  /** Writes an update that is worked out inside the write. */
  private writeUpdate(
    request: IContentRequest,
    downtimeId: string,
    writtenTexts: readonly IChangeText[],
    decide: (context: IContentWriteContext) => Promise<IDecidedNewUpdate>,
  ): Promise<IChangeRecord> {
    const { pageId, actor } = request.change;
    const target = { kind: ChangeTargetKind.incident, id: downtimeId };
    return this.write(request, { action: 'addUpdate', target, writtenTexts }, async (context) => {
      const { fields, conditions } = await decide(context);
      const present = await requireDowntime(context.reader, pageId, downtimeId);
      await assertIdsFree(context.reader, [fields.updateId]);
      const updates = addDowntimeUpdate(actor.kind, present, fields, context.atMs);
      const changed = { ...present, updates };
      const statements = await this.records.planDowntime(context, pageId, changed, present);
      const cause = { maker: actor.kind, updateId: fields.updateId, atMs: context.atMs };
      const notices = this.notices.planUpdateNotice(cause);
      return { statements: [...statements, ...notices], replacedTexts: [], conditions };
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
