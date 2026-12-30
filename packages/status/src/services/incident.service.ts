import type { IRandom } from '@stainlex/writer-kit';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChange } from '../interfaces/i-change.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentChange } from '../interfaces/i-incident-change.js';
import type { IIncidentFields } from '../interfaces/i-incident-fields.js';
import type { IIncidentListEntry } from '../interfaces/i-incident-list-entry.js';
import type { IIncidentListQuery } from '../interfaces/i-incident-list-query.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import type { IIncidentUpdate } from '../interfaces/i-incident-update.js';
import type { IIncidentUpdateEdit } from '../interfaces/i-incident-update-edit.js';
import type { IIncidentUpdateFields } from '../interfaces/i-incident-update-fields.js';
import type { DecideAddition } from '../interfaces/i-write-addition.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { mergeFields } from './change-texts.function.js';
import { toDismissalStatements } from './failure-dismissal.function.js';
import {
  assertComponentsKnown,
  assertIncidentName,
  assertUpdateText,
  orderIncidentUpdates,
} from './incident-check.function.js';
import { assertMoveAllowed } from './incident-move.function.js';
import { describeNewIncident } from './incident-opening.function.js';
import type { IncidentRecordService } from './incident-record.service.js';
import type { NoticeService } from './notice.service.js';
import { applyUpdateEdit, describeNextUpdate } from './incident-update.function.js';
import { toIncidentTexts } from './incident-texts.function.js';
import { assertMomentsInRange } from './moment-range.function.js';
import { readIncident } from './read-incident.function.js';
import { readIncidentList } from './read-incident-list.function.js';
import { assertIdsFree, createStatusId } from './status-id.function.js';

/** An update still to be put into the timeline of an incident. */
type NewUpdate = IIncidentUpdateFields &
  Required<Pick<IIncidentUpdateFields, 'updateId'>> &
  Pick<IIncidentChange, 'usualMessage'>;

/** What a maker adds who decides everything before the write. */
const addNothing: DecideAddition = () => Promise.resolve({ statements: [], conditions: [] });

/** An incident still to be opened. */
type NewOpening = IIncidentOpening & Required<Pick<IIncidentOpening, 'id' | 'updateId'>>;

/**
 * Opens, updates, corrects and deletes the incidents of a page, drafts and past ones included (F50, design part 2 §7;
 * SP-29 to SP-34, SP-37, SP-44).
 *
 * @remarks
 * Which states may follow each other is in `incidentMoves` and nowhere else. An incident's times may lie in the past, and
 * may be corrected: the uptime of its components follows.
 */
export class IncidentService {
  /**
   * @param store - reads and writes the page.
   * @param records - turns an incident as it is to be into statements.
   * @param notices - writes down what people are to be told.
   * @param random - for the ids of incidents and updates.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly records: IncidentRecordService,
    private readonly notices: NoticeService,
    private readonly random: IRandom,
  ) {}

  /**
   * Reads one incident with its timeline, whatever its state.
   *
   * @param pageId - the page.
   * @param incidentId - the incident.
   * @returns the incident; `null` when there is none. A draft must not reach a reader of the page.
   */
  read(pageId: string, incidentId: string): Promise<IIncident | null> {
    return readIncident(this.store.reader, pageId, incidentId);
  }

  /**
   * Lists incidents without their timelines.
   *
   * @param pageId - the page.
   * @param query - which ones. Drafts are among them when it asks for them, and must not reach a reader of the page.
   * @returns the incidents, the one that began last first.
   */
  list(pageId: string, query: IIncidentListQuery): Promise<IIncidentListEntry[]> {
    return readIncidentList(this.store.reader, pageId, query);
  }

  /**
   * Opens an incident: a public one, a draft, or one that is over already.
   *
   * @param request - who asks.
   * @param opening - its first state, title and update.
   * @param decide - decides inside the write whether the change is still wanted, and what is written with it.
   * @returns the change as logged; its target is the new incident.
   * @throws {ChangeRefusedException} when the maker may not open one in this state, or a text, a time or an id does not fit.
   * @throws {TargetMissingException} when one of the components is not there.
   */
  open(
    request: IContentRequest,
    opening: IIncidentOpening,
    decide = addNothing,
  ): Promise<IChangeRecord> {
    const id = opening.id ?? createStatusId(this.random);
    const updateId = opening.updateId ?? createStatusId(this.random);
    const { pageId, actor } = request.change;
    // A chosen id must be the same in a repeat; one that is made here never is.
    const target = { kind: ChangeTargetKind.incident, id, isNew: opening.id === undefined };
    const change = { action: 'create', target, writtenTexts: toIncidentTexts(opening) };
    return this.write(request, change, async (context) => {
      const { statements: added, conditions } = await decide(context);
      const incident = await describeOpened(context, request, { ...opening, id, updateId });
      const statements = await this.records.planIncident(context, pageId, incident, null);
      const notices = this.planNotice(context, actor.kind, updateId);
      return { statements: [...statements, ...added, ...notices], replacedTexts: [], conditions };
    });
  }

  /**
   * Works out an incident as opening it would make it, refuses what that would refuse, and writes nothing.
   *
   * @param request - who asks.
   * @param opening - its first state, title and update.
   * @param atMs - the time now.
   * @returns the incident. Its ids are made up: opening it makes others.
   * @throws {ChangeRefusedException} as {@link open} does.
   * @throws {TargetMissingException} when one of the components is not there.
   */
  async preview(
    request: IContentRequest,
    opening: IIncidentOpening,
    atMs: number,
  ): Promise<IIncident> {
    const { id = createStatusId(this.random), updateId = createStatusId(this.random) } = opening;
    const context = { reader: this.store.reader, atMs };
    return this.records.resolveIncident(
      await describeOpened(context, request, { ...opening, id, updateId }),
    );
  }

  /**
   * Adds an update: a new text, state or component status. This also publishes, withdraws and dismisses a draft, and
   * reopens an incident.
   *
   * @remarks
   * An update with an earlier time is put in its place, and the present state follows from the whole timeline: a late
   * "identified" does not reopen what was resolved after it.
   *
   * @param request - who asks.
   * @param incidentId - the incident.
   * @param fields - what the update says; a state left out stays.
   * @param decide - decides inside the write whether the change is still wanted, and what is written with it.
   * @returns the change as logged.
   * @throws {ChangeRefusedException} when the move is not in the table, or a text, a time or an id does not fit.
   * @throws {TargetMissingException} when the incident or one of the components is not there.
   */
  update(
    request: IContentRequest,
    incidentId: string,
    fields: IIncidentUpdateFields,
    decide = addNothing,
  ): Promise<IChangeRecord> {
    const updateId = fields.updateId ?? createStatusId(this.random);
    const { pageId, actor } = request.change;
    const change = toIncidentChange(incidentId, 'addUpdate', toIncidentTexts(fields));
    return this.write(request, change, async (context) => {
      const { statements: added, conditions } = await decide(context);
      const present = await requireIncident(context.reader, pageId, incidentId);
      const updates = await addUpdate(context, request, present, { ...fields, updateId });
      const changed = { ...present, updates };
      const statements = await this.planChange(context, request, present, changed);
      const notices = this.planNotice(context, actor.kind, updateId);
      return { statements: [...statements, ...added, ...notices], replacedTexts: [], conditions };
    });
  }

  /**
   * Changes the incident itself: its title, its impact by hand, or when the trouble began. What is said with it becomes an
   * update in the same write, so that readers never see the one without the other.
   *
   * @param request - who asks.
   * @param incidentId - the incident.
   * @param fields - what is to change; a field left out stays as it is.
   * @param decide - decides inside the write whether the change is still wanted, and what is written with it.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when the title does not fit, or the start is still to come or after the first update;
   *   and as {@link update} does for what is said.
   * @throws {TargetMissingException} when the incident or one of the components is not there.
   */
  change(
    request: IContentRequest,
    incidentId: string,
    fields: IIncidentChange,
    decide = addNothing,
  ): Promise<IChangeRecord> {
    const updateId = fields.updateId ?? createStatusId(this.random);
    const { name, impactOverride, startedAt, metadataJson, ...said } = fields;
    const newFields = { name, impactOverride, startedAt, metadataJson };
    const change = toIncidentChange(incidentId, 'change', toIncidentTexts(fields));
    return this.write(request, change, async (context) => {
      const { statements: added, conditions } = await decide(context);
      const present = await requireIncident(context.reader, request.change.pageId, incidentId);
      assertMomentsInRange({ startedAt });
      const presentFields = toIncidentFields(present);
      const changed = { ...present, ...mergeFields(presentFields, newFields) };
      assertIncidentName(changed.name);
      const next = nameComponents(present, { ...said, updateId });
      if (isSayingSomething(present, next)) {
        changed.updates = await addUpdate(context, request, changed, next);
      }
      orderIncidentUpdates(changed, context.atMs, [fields.startedAt]);
      const setNames = new Set(toIncidentTexts(newFields).map((text) => text.name));
      const statements = await this.planChange(context, request, present, changed);
      return {
        statements: [
          ...statements,
          ...added,
          ...this.planNotice(context, request.change.actor.kind, updateId),
        ],
        replacedTexts: toIncidentTexts(presentFields).filter((text) => setNames.has(text.name)),
        conditions,
      };
    });
  }

  /**
   * Corrects a past update. The page then marks it "edited", and the change log keeps the old text.
   *
   * @remarks
   * The time an incident ended is the time of the update that resolved it, so this corrects that too.
   *
   * @param request - who asks.
   * @param incidentId - the incident.
   * @param updateId - the update.
   * @param edit - its new text or time; what is left out stays.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when there is no such update, the text does not fit, or the time is still to come or
   *   would change the order of the updates.
   * @throws {TargetMissingException} when the incident is not there.
   */
  editUpdate(
    request: IContentRequest,
    incidentId: string,
    updateId: string,
    edit: Partial<IIncidentUpdateEdit>,
  ): Promise<IChangeRecord> {
    const texts = toIncidentTexts({ updateId, ...edit });
    const change = toIncidentChange(incidentId, 'editUpdate', texts);
    return this.write(request, change, async (context) => {
      const { reader, atMs } = context;
      const present = await requireIncident(reader, request.change.pageId, incidentId);
      assertMomentsInRange({ displayAt: edit.displayAt });
      const { updates, replaced } = applyUpdateEdit(present.updates, updateId, edit, atMs);
      updates.forEach(assertUpdateText);
      orderIncidentUpdates({ ...present, updates }, atMs, [edit.displayAt]);
      const changed = { ...present, updates };
      const statements = await this.planChange(context, request, present, changed);
      const cause = { maker: request.change.actor.kind, updateId, atMs };
      const notices = this.notices.planEditedNotice(cause, edit, replaced);
      return {
        statements: [...statements, ...notices],
        replacedTexts: toIncidentTexts(replaced),
      };
    });
  }

  /**
   * Deletes an incident with its updates and its components. The change log keeps who did it, when, and every text.
   *
   * @remarks
   * What its components showed stays in their record and in their uptime, because it was so on the page; Statuspage's uptime
   * follows the components' states as well, and not the incidents (raw 15 §2.3). Only an incident that was over before it
   * was on the page takes its hours with it: a mistake in one could not be put right otherwise.
   *
   * @param request - who asks.
   * @param incidentId - the incident.
   * @returns the change as logged, with the incident's texts, its oldest update first.
   * @throws {TargetMissingException} when the incident is not there.
   */
  delete(request: IContentRequest, incidentId: string): Promise<IChangeRecord> {
    const { pageId } = request.change;
    const change = toIncidentChange(incidentId, 'delete', []);
    return this.write(request, change, async (context) => {
      const present = await requireIncident(context.reader, pageId, incidentId);
      return this.records.planDeletion(context, pageId, present);
    });
  }

  /** @returns the statements that write down that people are to be told of an update, if the change has made it. */
  private planNotice(
    { atMs }: IContentWriteContext,
    maker: ChangeActorKind,
    updateId: string,
  ): IStatusStatement[] {
    return this.notices.planUpdateNotice({ maker, updateId, atMs });
  }

  /** Makes a content write for a request. */
  private write(
    { seenRevision, change }: IContentRequest,
    work: Pick<IChange, 'action' | 'target' | 'writtenTexts'>,
    plan: IContentWrite['plan'],
  ): Promise<IChangeRecord> {
    return this.store.contentWrites.write({ seenRevision, change: { ...change, ...work }, plan });
  }

  /**
   * Plans a change to an incident that exists. Whoever is not the monitor takes it out of the monitor's hands, and decides
   * with it about the failure it is about.
   */
  private async planChange(
    context: IContentWriteContext,
    { change: { pageId, actor } }: IContentRequest,
    present: IIncident,
    changed: IIncident,
  ): Promise<IStatusStatement[]> {
    const isMonitor = actor.kind === ChangeActorKind.monitor;
    const next = { ...changed, isAutomatic: present.isAutomatic && isMonitor };
    const statements = await this.records.planIncident(context, pageId, next, present);
    const dismissals = toDismissalStatements(present, this.records.resolveIncident(next));
    return isMonitor ? statements : [...statements, ...dismissals];
  }
}

/** @returns a new incident with its first update; throws when it may not be opened so. */
async function describeOpened(
  { reader, atMs }: IContentWriteContext,
  { change: { pageId, actor } }: IContentRequest,
  opening: NewOpening,
): Promise<IIncident> {
  assertMomentsInRange(opening);
  await assertIdsFree(reader, [opening.id, opening.updateId]);
  assertMoveAllowed(actor.kind, null, [null, opening.state], atMs);
  assertIncidentName(opening.name);
  await assertComponentsKnown(reader, pageId, opening.components ?? [], []);
  const incident = describeNewIncident(opening, actor.kind, atMs);
  incident.updates.forEach(assertUpdateText);
  orderIncidentUpdates(incident, atMs, [opening.startedAt, opening.displayAt]);
  return incident;
}

/** @returns the updates of an incident with a new one in its place; throws when it does not fit there. */
async function addUpdate(
  { reader, atMs }: IContentWriteContext,
  { change: { pageId, actor } }: IContentRequest,
  incident: IIncident,
  fields: NewUpdate,
): Promise<IIncidentUpdate[]> {
  assertMomentsInRange({ displayAt: fields.displayAt });
  await assertIdsFree(reader, [fields.updateId]);
  const { usualMessage = '', ...said } = fields;
  const { update: described, from } = describeNextUpdate(incident, said, atMs);
  const update = described.body === '' ? { ...described, body: usualMessage } : described;
  assertMoveAllowed(actor.kind, incident, [from, update.state], atMs);
  await assertComponentsKnown(reader, pageId, fields.components ?? [], incident.components);
  assertUpdateText(update);
  const updates = [...incident.updates, update];
  return orderIncidentUpdates({ ...incident, updates }, atMs, [fields.displayAt]);
}

/** @returns the fields a maker sets on an incident itself. */
function toIncidentFields({
  name,
  impactOverride,
  startedAt,
  metadataJson,
}: IIncident): IIncidentFields {
  return { name, impactOverride, startedAt, metadataJson };
}

/** @returns what an update says, with the components that are only named: one the incident does not have yet works. */
function nameComponents(
  { components: present }: IIncident,
  { namedComponentIds = [], components = [], ...fields }: NewUpdate & IIncidentChange,
): NewUpdate {
  const knownIds = new Set([...present, ...components].map(({ id }) => id));
  const named = namedComponentIds
    .filter((id) => !knownIds.has(id))
    .map((id) => ({ id, status: ComponentStatus.operational }));
  return { ...fields, components: [...components, ...named] };
}

/** @returns whether what comes with a change of an incident is an update: a text, another state, or a word on a component. */
function isSayingSomething(
  { state: present }: IIncident,
  { message, state = present, components = [] }: NewUpdate,
): boolean {
  return message !== undefined || state !== present || components.length > 0;
}

/** @returns what the change log says of a change to an incident that exists. */
function toIncidentChange(
  id: string,
  action: string,
  writtenTexts: readonly IChangeText[],
): Pick<IChange, 'action' | 'target' | 'writtenTexts'> {
  return { action, target: { kind: ChangeTargetKind.incident, id }, writtenTexts };
}

/** @returns the incident; throws when the page has none with this id. */
async function requireIncident(
  reader: IStatusReader,
  pageId: string,
  incidentId: string,
): Promise<IIncident> {
  const incident = await readIncident(reader, pageId, incidentId);
  if (incident === null) throw new TargetMissingException(ChangeTargetKind.incident);
  return incident;
}
