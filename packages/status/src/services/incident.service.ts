import type { IRandom } from '@stainlex/writer-kit';

import { publicIncidentStates } from '../constants/incident-moves.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { IncidentOrigin } from '../enums/incident-origin.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { IIncidentFields } from '../interfaces/i-incident-fields.js';
import type { IIncidentOpening } from '../interfaces/i-incident-opening.js';
import type { IIncidentUpdateEdit } from '../interfaces/i-incident-update-edit.js';
import type { IIncidentUpdateFields } from '../interfaces/i-incident-update-fields.js';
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
import type { IncidentRecordService } from './incident-record.service.js';
import {
  applyUpdateEdit,
  describeNextUpdate,
  toUpdateComponents,
} from './incident-update.function.js';
import { toIncidentTexts } from './incident-texts.function.js';
import { readIncident } from './read-incident.function.js';
import { assertIdsFree, createStatusId } from './status-id.function.js';

/** What a maker's incidents are said to come from; a person's when it is not here. */
const originOfMaker: ReadonlyMap<ChangeActorKind, IncidentOrigin> = new Map([
  [ChangeActorKind.monitor, IncidentOrigin.monitor],
  [ChangeActorKind.emergency, IncidentOrigin.emergency],
  [ChangeActorKind.import, IncidentOrigin.import],
]);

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
    return this.write(request, id, 'create', toIncidentTexts(opening), async (context) => {
      const { reader, atMs } = context;
      await assertIdsFree(reader, [id, updateId]);
      const { state, name, components = [], startedAt, displayAt } = opening;
      assertMoveAllowed(actor.kind, null, [null, state], atMs);
      assertIncidentName(name);
      await assertComponentsKnown(reader, pageId, components, []);
      const hasBothTimes = startedAt !== undefined && displayAt !== undefined;
      if (state === IncidentState.resolved && !hasBothTimes) {
        throw new ChangeRefusedException(ChangeRefusal.pastTimesMissing);
      }
      const isPublic = publicIncidentStates.includes(state);
      const update = {
        ...{ id: updateId, state, body: opening.message ?? '', createdAt: atMs, editedAt: null },
        ...{ displayAt: displayAt ?? atMs, isPublic },
        components: toUpdateComponents(components, state),
      };
      assertUpdateText(update);
      const incident: IIncident = {
        ...{ id, state, name, components: [], updates: [update] },
        ...{ impact: IncidentImpact.none, impactOverride: opening.impactOverride ?? null },
        origin: originOfMaker.get(actor.kind) ?? IncidentOrigin.person,
        ...{ isAutomatic: actor.kind === ChangeActorKind.monitor, isBackfilled: false },
        ...{ startedAt: startedAt ?? update.displayAt, createdAt: atMs, updatedAt: atMs },
        ...{ publishedAt: null, monitoringAt: null, resolvedAt: null },
      };
      orderIncidentUpdates(incident, atMs, [startedAt, displayAt]);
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
    const texts = toIncidentTexts(fields);
    return this.write(request, incidentId, 'addUpdate', texts, async (context) => {
      const { reader, atMs } = context;
      const present = await requireIncident(reader, pageId, incidentId);
      await assertIdsFree(reader, [updateId]);
      const { update, from } = describeNextUpdate(present, { ...fields, updateId }, atMs);
      assertMoveAllowed(actor.kind, present, [from, update.state], atMs);
      await assertComponentsKnown(reader, pageId, fields.components ?? [], present.components);
      assertUpdateText(update);
      return this.planChange(context, request, present, {
        ...present,
        updates: orderIncidentUpdates(
          { ...present, updates: [...present.updates, update] },
          ...[atMs, [fields.displayAt]],
        ),
      });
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
    const texts = toIncidentTexts(fields);
    return this.write(request, incidentId, 'change', texts, async (context) => {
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
      return this.planChange(context, request, present, changed, replacedTexts);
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
    return this.write(request, incidentId, 'editUpdate', texts, async (context) => {
      const { reader, atMs } = context;
      const present = await requireIncident(reader, request.change.pageId, incidentId);
      const { updates, replaced } = applyUpdateEdit(present.updates, updateId, edit, atMs);
      updates.forEach(assertUpdateText);
      orderIncidentUpdates({ ...present, updates }, atMs, [edit.displayAt]);
      const changed = { ...present, updates };
      return this.planChange(context, request, present, changed, toIncidentTexts(replaced));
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
    return this.write(request, incidentId, 'delete', [], async ({ reader, atMs }) => {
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

  /** Makes a content write whose target is an incident. */
  private write(
    { seenRevision, change }: IContentRequest,
    incidentId: string,
    action: string,
    writtenTexts: readonly IChangeText[],
    plan: IContentWrite['plan'],
  ): Promise<IChangeRecord> {
    const target = { kind: ChangeTargetKind.incident, id: incidentId };
    return this.store.contentWrites.write({
      seenRevision,
      change: { ...change, action, target, writtenTexts },
      plan,
    });
  }

  /** Plans a change to an incident that exists. Whoever is not the monitor takes it out of the monitor's hands. */
  private async planChange(
    context: IContentWriteContext,
    { change: { pageId, actor } }: IContentRequest,
    present: IIncident,
    changed: IIncident,
    replacedTexts: readonly IChangeText[] = [],
  ): ReturnType<IContentWrite['plan']> {
    const isAutomatic = present.isAutomatic && actor.kind === ChangeActorKind.monitor;
    const incident = { ...changed, isAutomatic };
    const statements = await this.records.planIncident(context, pageId, incident, present);
    return { statements, replacedTexts };
  }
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
