import type { IRandom } from '@stainlex/writer-kit';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChange } from '../interfaces/i-change.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentFields } from '../interfaces/i-incident-fields.js';
import type { IIncidentListEntry } from '../interfaces/i-incident-list-entry.js';
import type { IIncidentListQuery } from '../interfaces/i-incident-list-query.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import type { IIncidentUpdateEdit } from '../interfaces/i-incident-update-edit.js';
import type { IIncidentUpdateFields } from '../interfaces/i-incident-update-fields.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { mergeFields, toChangeTexts } from './change-texts.function.js';
import type { ComponentStatusService } from './component-status.service.js';
import {
  assertComponentsKnown,
  assertIncidentName,
  assertUpdateText,
  orderIncidentUpdates,
} from './incident-check.function.js';
import { assertMoveAllowed } from './incident-move.function.js';
import { describeNewIncident } from './incident-opening.function.js';
import type { IncidentRecordService } from './incident-record.service.js';
import { applyUpdateEdit, describeNextUpdate } from './incident-update.function.js';
import { toIncidentTexts } from './incident-texts.function.js';
import { readIncident } from './read-incident.function.js';
import { readIncidentList } from './read-incident-list.function.js';
import { assertIdsFree, createStatusId } from './status-id.function.js';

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
   * @param statuses - keeps the record of what each component shows.
   * @param random - for the ids of incidents and updates.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly records: IncidentRecordService,
    private readonly statuses: ComponentStatusService,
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
   * @returns the change as logged; its target is the new incident.
   * @throws {ChangeRefusedException} when the maker may not open one in this state, or a text, a time or an id does not fit.
   * @throws {TargetMissingException} when one of the components is not there.
   */
  open(request: IContentRequest, opening: IIncidentOpening): Promise<IChangeRecord> {
    const id = opening.id ?? createStatusId(this.random);
    const updateId = opening.updateId ?? createStatusId(this.random);
    const { pageId, actor } = request.change;
    // A chosen id must be the same in a repeat; one that is made here never is.
    const target = { kind: ChangeTargetKind.incident, id, isNew: opening.id === undefined };
    const change = { action: 'create', target, writtenTexts: toIncidentTexts(opening) };
    return this.write(request, change, async (context) => {
      const { reader, atMs } = context;
      await assertIdsFree(reader, [id, updateId]);
      assertMoveAllowed(actor.kind, null, [null, opening.state], atMs);
      assertIncidentName(opening.name);
      await assertComponentsKnown(reader, pageId, opening.components ?? [], []);
      const incident = describeNewIncident({ ...opening, id, updateId }, actor.kind, atMs);
      incident.updates.forEach(assertUpdateText);
      orderIncidentUpdates(incident, atMs, [opening.startedAt, opening.displayAt]);
      return {
        statements: await this.records.planIncident(context, pageId, incident, null),
        replacedTexts: [],
      };
    });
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
   * @returns the change as logged.
   * @throws {ChangeRefusedException} when the move is not in the table, or a text, a time or an id does not fit.
   * @throws {TargetMissingException} when the incident or one of the components is not there.
   */
  update(
    request: IContentRequest,
    incidentId: string,
    fields: IIncidentUpdateFields,
  ): Promise<IChangeRecord> {
    const updateId = fields.updateId ?? createStatusId(this.random);
    const { pageId, actor } = request.change;
    const change = toIncidentChange(incidentId, 'addUpdate', toIncidentTexts(fields));
    return this.write(request, change, async (context) => {
      const { reader, atMs } = context;
      const present = await requireIncident(reader, pageId, incidentId);
      await assertIdsFree(reader, [updateId]);
      const { update, from } = describeNextUpdate(present, { ...fields, updateId }, atMs);
      assertMoveAllowed(actor.kind, present, [from, update.state], atMs);
      await assertComponentsKnown(reader, pageId, fields.components ?? [], present.components);
      assertUpdateText(update);
      const updates = orderIncidentUpdates(
        { ...present, updates: [...present.updates, update] },
        atMs,
        [fields.displayAt],
      );
      const changed = { ...present, updates };
      const statements = await this.planChange(context, request, present, changed);
      return { statements, replacedTexts: [] };
    });
  }

  /**
   * Changes the incident itself: its title, its impact by hand, or when the trouble began.
   *
   * @param request - who asks.
   * @param incidentId - the incident.
   * @param fields - what is to change; a field left out stays as it is.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when the title does not fit, or the start is still to come or after the first update.
   * @throws {TargetMissingException} when the incident is not there.
   */
  change(
    request: IContentRequest,
    incidentId: string,
    fields: Partial<IIncidentFields>,
  ): Promise<IChangeRecord> {
    const change = toIncidentChange(incidentId, 'change', toIncidentTexts(fields));
    return this.write(request, change, async (context) => {
      const present = await requireIncident(context.reader, request.change.pageId, incidentId);
      const { name, impactOverride, startedAt } = present;
      const presentFields: IIncidentFields = { name, impactOverride, startedAt };
      const changed = { ...present, ...mergeFields(presentFields, fields) };
      assertIncidentName(changed.name);
      orderIncidentUpdates(changed, context.atMs, [fields.startedAt]);
      const replacedTexts = toIncidentTexts({
        name: fields.name === undefined ? undefined : name,
        impactOverride: fields.impactOverride === undefined ? undefined : impactOverride,
        startedAt: fields.startedAt === undefined ? undefined : startedAt,
      });
      const statements = await this.planChange(context, request, present, changed);
      return { statements, replacedTexts };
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
      const { updates, replaced } = applyUpdateEdit(present.updates, updateId, edit, atMs);
      updates.forEach(assertUpdateText);
      orderIncidentUpdates({ ...present, updates }, atMs, [edit.displayAt]);
      const changed = { ...present, updates };
      const statements = await this.planChange(context, request, present, changed);
      return { statements, replacedTexts: toIncidentTexts(replaced) };
    });
  }

  /**
   * Deletes an incident with its updates and its components. The change log keeps who did it, when, and every text.
   *
   * @remarks
   * What its components showed stays in their record and in their uptime, because it was so on the page; Statuspage's uptime
   * follows the components' states as well, and not the incidents (raw 15 §2.3). If the outage itself is wrong, its times
   * or components are corrected first.
   *
   * @param request - who asks.
   * @param incidentId - the incident.
   * @returns the change as logged, with the incident's texts, its oldest update first.
   * @throws {TargetMissingException} when the incident is not there.
   */
  delete(request: IContentRequest, incidentId: string): Promise<IChangeRecord> {
    const { pageId } = request.change;
    const change = toIncidentChange(incidentId, 'delete', []);
    return this.write(request, change, async ({ reader, atMs }) => {
      const { name, state, updates } = await requireIncident(reader, pageId, incidentId);
      return {
        statements: [
          { sql: 'DELETE FROM incident WHERE id = ?1', values: [incidentId] },
          ...this.statuses.toSpanStatements(pageId, atMs),
        ],
        replacedTexts: [
          ...toChangeTexts({ name, state }),
          ...updates.flatMap(({ body, displayAt }) =>
            toIncidentTexts({ displayAt, message: body }),
          ),
        ],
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

  /** Plans a change to an incident that exists. Whoever is not the monitor takes it out of the monitor's hands. */
  private planChange(
    context: IContentWriteContext,
    { change: { pageId, actor } }: IContentRequest,
    present: IIncident,
    changed: IIncident,
  ): Promise<IStatusStatement[]> {
    const isAutomatic = present.isAutomatic && actor.kind === ChangeActorKind.monitor;
    return this.records.planIncident(context, pageId, { ...changed, isAutomatic }, present);
  }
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
