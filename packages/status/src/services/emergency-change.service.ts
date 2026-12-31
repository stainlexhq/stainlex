import { publicEventStates } from '../constants/public-event-states.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { EmergencyEntryState } from '../enums/emergency-entry-state.enum.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IContentWritePlan } from '../interfaces/i-content-write-plan.js';
import type { IEmergencyEvent } from '../interfaces/i-emergency-event.js';
import type { EmergencyFile, IEmergencyChangeOf } from '../interfaces/i-emergency-file.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { toChangeTexts } from './change-texts.function.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import {
  isOverruled,
  listEntryStatements,
  readEventEntries,
  toEntryInsert,
} from './emergency-entry.function.js';
import type { EmergencyEventService } from './emergency-event.service.js';
import {
  isOpeningAction,
  orderEmergencyFiles,
  readFileTime,
  toEmergencyUpdate,
} from './emergency-fields.function.js';
import { describeFileDeed, describeTextDeed } from './emergency-log.function.js';
import { describeMisfit, isPassingFault } from './emergency-refusal.function.js';
import type { IncidentRecordService } from './incident-record.service.js';
import { readComponents } from './read-components.function.js';
import { readDowntime } from './read-downtime.function.js';
import { readIncident } from './read-incident.function.js';
import { type EventRecord, isDowntimeRecord } from './site-event-record.function.js';
import { assertIdsFree } from './status-id.function.js';
import { withoutMessages } from './take-back-event.function.js';

/** What turns a changed page into statements, as for a change in the admin. */
interface IEmergencyChangeServices {
  /** Puts files into an incident or a downtime: the same rules as on a page made without the admin. */
  emergencyEvents: EmergencyEventService;
  records: IncidentRecordService;
  history: ComponentHistoryService;
  statuses: ComponentStatusService;
}

/**
 * Writes one file of `emergency/` into the database (F50, design part 1 §5.4): its change, its row in the change log and its
 * row in `emergencyEntry`, all or nothing. Its id is that of the change, so it is written once however often it is tried.
 *
 * @remarks
 * **The page stays as the command line has drawn it.** An incident gets its files from `EmergencyEventService`, as there. So a
 * late file is put in its place and sends the later ones through the rules again, and every time counts from the file's own,
 * also when that is ahead of this server's clock. Only the change log has the time of the intake.
 */
export class EmergencyChangeService {
  /**
   * @param store - reads and writes the page.
   * @param services - turn what is to be into statements.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly services: IEmergencyChangeServices,
  ) {}

  /**
   * Writes a file, or only its text when the rest does not fit.
   *
   * @param pageId - the page.
   * @param file - the file.
   * @returns why only its text could be added, as the end of a sentence; `null` when all of it fits.
   * @throws whatever refuses the file, nothing written.
   */
  async write(pageId: string, file: EmergencyFile): Promise<string | null> {
    try {
      await this.attempt(pageId, file, false);
      return null;
    } catch (error) {
      const hasText =
        !isOpeningAction(file.action) && toEmergencyUpdate(file).message !== undefined;
      if (isPassingFault(error) || !hasText) throw error;
      await this.attempt(pageId, file, true);
      return describeMisfit(error);
    }
  }

  private async attempt(pageId: string, file: EmergencyFile, isTextOnly: boolean): Promise<void> {
    const deed = isTextOnly ? describeTextDeed(file) : describeFileDeed(file);
    const actor = { kind: ChangeActorKind.emergency, id: null };
    await this.store.contentWrites.write({
      seenRevision: null,
      change: { id: file.id, pageId, actor, ...deed },
      plan: (context) =>
        file.action === EmergencyAction.setComponent
          ? this.planComponent(context, pageId, file, file.fields)
          : this.planEvent(context, pageId, file, isTextOnly),
    });
  }

  /** Plans what a file changes for an incident or a downtime, and for the files that come after it. */
  private async planEvent(
    { reader }: IContentWriteContext,
    pageId: string,
    file: EmergencyFile,
    isTextOnly: boolean,
  ): Promise<IContentWritePlan> {
    const incidentId = file.incidentId ?? '';
    await assertIdsFree(reader, isOpeningAction(file.action) ? [incidentId, file.id] : [file.id]);
    const present = await readPublicEvent(reader, pageId, incidentId);
    const entries = await readEventEntries(reader, incidentId);
    const componentIds = await readComponentIds(reader, pageId);
    const outcome = this.services.emergencyEvents.applyFiles({
      ...{ record: present, componentIds, heldIds: entries.heldIds },
      files: orderEmergencyFiles([...entries.files, file]),
    });
    const written = requireRecord(file, outcome, isTextOnly);
    // After a restore the lost server may have told people of it already.
    const isSilent = present === null && (await isPageRestored(reader, pageId));
    const record = isSilent ? withoutMessages(written) : written;
    const atMs = Math.max(present?.updatedAt ?? 0, readFileTime(file));
    return {
      statements: [
        ...(await this.planRecord({ reader, atMs }, pageId, record, present)),
        ...listEntryStatements(file, outcome, entries),
      ],
      replacedTexts: [],
    };
  }

  /** Plans an incident or a downtime as the files make it. A person wrote them, so it is out of the monitor's hands. */
  private planRecord(
    context: IContentWriteContext,
    pageId: string,
    record: EventRecord,
    present: EventRecord | null,
  ): Promise<IStatusStatement[]> {
    const { records } = this.services;
    if (!isDowntimeRecord(record)) {
      return records.planIncident(context, pageId, { ...record, isAutomatic: false }, present);
    }
    const presentDowntime = present !== null && isDowntimeRecord(present) ? present : null;
    return records.planDowntime(context, pageId, record, presentDowntime);
  }

  /** Plans the status somebody set by hand, from when they set it. */
  private async planComponent(
    { reader }: IContentWriteContext,
    pageId: string,
    file: EmergencyFile,
    { componentId, status }: IEmergencyChangeOf<EmergencyAction.setComponent>['fields'],
  ): Promise<IContentWritePlan> {
    const components = await readComponents(reader, pageId);
    const present = components.find(({ id }) => id === componentId);
    if (present?.archivedAt !== null) throw new TargetMissingException(ChangeTargetKind.component);
    const entry = toEntryInsert(file, { state: EmergencyEntryState.takenIn, reason: null });
    if (await isOverruled(reader, componentId, file)) {
      return { statements: [entry], replacedTexts: [] };
    }
    const { history, statuses } = this.services;
    const startedAt = readFileTime(file);
    const byHand = await history.planHandStatus(reader, { componentId, status, startedAt });
    const ownStatus = byHand.isLastWord ? status : present.ownStatus;
    return {
      statements: [
        ...byHand.statements,
        {
          sql: 'UPDATE component SET ownStatus = ?2, updatedAt = ?3 WHERE id = ?1',
          values: [componentId, ownStatus, Math.max(present.updatedAt, startedAt)],
        },
        ...statuses.toSpanStatements(pageId, startedAt),
        entry,
      ],
      replacedTexts: toChangeTexts({ ownStatus: present.ownStatus }),
    };
  }
}

/** @returns whether the page was restored, and no owner has looked at it yet. */
async function isPageRestored(reader: IStatusReader, pageId: string): Promise<boolean> {
  const rows = await reader.readAll<object>({
    sql: 'SELECT 1 FROM publication WHERE pageId = ?1 AND restoredAt IS NOT NULL',
    values: [pageId],
  });
  return rows.length > 0;
}

/** @returns what the files made; throws when the file is not in it as it was to be. */
function requireRecord(
  { id }: EmergencyFile,
  { heldIds, record, refusals }: IEmergencyEvent,
  isTextOnly: boolean,
): EventRecord {
  const refusal = refusals.get(id);
  const isWritten = heldIds.has(id) && (isTextOnly || refusal === undefined);
  if (isWritten && record !== null) return record;
  throw refusal ?? new TargetMissingException(ChangeTargetKind.incident);
}

/** @returns the incident or the downtime with an id; `null` when readers see none, as with a draft. */
async function readPublicEvent(
  reader: IStatusReader,
  pageId: string,
  id: string,
): Promise<EventRecord | null> {
  const event =
    (await readIncident(reader, pageId, id)) ?? (await readDowntime(reader, pageId, id));
  return event !== null && publicEventStates.includes(event.state) ? event : null;
}

/** @returns the ids of the components on the page. */
async function readComponentIds(
  reader: IStatusReader,
  pageId: string,
): Promise<ReadonlySet<string>> {
  const components = await readComponents(reader, pageId);
  const shown = components.filter(({ archivedAt }) => archivedAt === null);
  return new Set(shown.map(({ id }) => id));
}
