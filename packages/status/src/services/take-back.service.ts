import type { IRandom } from '@stainlex/writer-kit';

import { lostRecordField, restoreActions } from '../constants/restore-actions.constant.js';
import { silentTelling } from '../constants/silent-telling.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IChangeText } from '../interfaces/i-change-text.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { PageFields } from '../interfaces/i-page-fields.js';
import type { IPublishedPage } from '../interfaces/i-restored-page.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ComponentStatusService } from './component-status.service.js';
import { toDowntimeTexts } from './downtime-fields.function.js';
import type { IncidentRecordService } from './incident-record.service.js';
import type { PageSettingsService } from './page-settings.service.js';
import { readDowntime } from './read-downtime.function.js';
import { readIncident } from './read-incident.function.js';
import { type EventRecord, isDowntimeRecord } from './site-event-record.function.js';
import { createStatusId } from './status-id.function.js';
import { listUntoldComponents, planComponents } from './take-back-component.function.js';
import { mergePublicEvent } from './take-back-event.function.js';
import { planLinkedPages } from './take-back-linked-page.function.js';
import type { TakeBackRecordService } from './take-back-record.service.js';

/** What turns the parts of a model into statements. */
interface ITakeBackServices {
  records: IncidentRecordService;
  statuses: ComponentStatusService;
  pageSettings: Pick<PageSettingsService, 'read' | 'change'>;
  componentRecords: TakeBackRecordService;
}

/** An event of the page, and what the database has of it. */
interface IKnownEvent {
  event: ISiteEvent;
  present: EventRecord | null;
}

/**
 * Takes back from the public model what a restored database does not know (F50, design part 3 §16.2).
 *
 * @remarks
 * Each thing is one write of its own, and is left alone when the database has it as new as the page. So whoever is stopped
 * begins again and does nothing twice.
 */
export class TakeBackService {
  /**
   * @param store - reads and writes the page.
   * @param services - turn what is to be into statements.
   * @param random - for the ids of the changes.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly services: ITakeBackServices,
    private readonly random: IRandom,
  ) {}

  /**
   * Takes the page's own name and look back.
   *
   * @param pageId - the page.
   * @param model - the public model.
   */
  async takeBackSettings(pageId: string, { page }: ISiteModel): Promise<void> {
    const { id: _id, url: _url, ...fields } = page;
    const present = await this.services.pageSettings.read(pageId);
    const names = Object.keys(present) as Array<keyof PageFields>;
    const isKnown = names.every(
      (name) => JSON.stringify(present[name]) === JSON.stringify(fields[name]),
    );
    if (!isKnown) await this.services.pageSettings.change(this.createRequest(pageId), fields);
  }

  /**
   * Takes back the groups and components that were added or changed, and the names of those that only an event still has.
   *
   * @param pageId - the page.
   * @param model - the public model.
   * @param isPageRight - whether the page wins also over what was changed here later.
   */
  async takeBackComponents(pageId: string, model: ISiteModel, isPageRight: boolean): Promise<void> {
    const { reader } = this.store;
    const wanted = { pageId, model, isPageRight };
    if ((await planComponents({ reader, atMs: 0 }, wanted)).length === 0) return;
    const untoldIds = await listUntoldComponents(reader, wanted);
    await this.store.contentWrites.write({
      ...this.createWrite(pageId, ChangeTargetKind.page, pageId, toLostRecordTexts(untoldIds)),
      plan: async (context) => ({
        statements: [
          ...(await planComponents(context, wanted)),
          ...this.services.statuses.toSpanStatements(pageId, context.atMs),
        ],
        replacedTexts: [],
      }),
    });
  }

  /**
   * Takes the list of other status pages back.
   *
   * @param pageId - the page.
   * @param model - the public model, which is right about the list. A command without the admin never changes it, so a database
   *   that knows the published change has the list as new as the page.
   */
  async takeBackLinkedPages(pageId: string, { linkedPages }: ISiteModel): Promise<void> {
    if ((await planLinkedPages(this.store.reader, pageId, linkedPages)).length === 0) return;
    await this.store.contentWrites.write({
      ...this.createWrite(pageId, ChangeTargetKind.page, pageId),
      plan: async ({ reader }) => ({
        statements: await planLinkedPages(reader, pageId, linkedPages),
        replacedTexts: [],
      }),
    });
  }

  /**
   * Takes incidents and downtimes back, with the updates the database lacks.
   *
   * @param pageId - the page.
   * @param model - the public model. Its components must be in the database.
   * @param isPageRight - whether the page wins also over what was changed here later. If not, what was deleted here is only not
   *   published yet, and stays deleted.
   */
  async takeBackEvents(
    pageId: string,
    { events }: ISiteModel,
    isPageRight: boolean,
  ): Promise<void> {
    const deletedIds = isPageRight ? new Set<string>() : await this.readDeletedIds(pageId);
    for (const event of events) {
      if (!deletedIds.has(event.id)) await this.takeBackEvent(pageId, event, isPageRight);
    }
  }

  /**
   * Takes back what components showed since the backup, so that their uptime is what readers saw. What cannot be taken back is
   * noted in the log, for Home to name it.
   *
   * @param pageId - the page.
   * @param published - what is public. Its components, incidents and downtimes must be in the database.
   */
  async takeBackRecords(pageId: string, published: IPublishedPage): Promise<void> {
    const { componentRecords } = this.services;
    const present = await componentRecords.plan({ reader: this.store.reader, atMs: 0 }, published);
    if (present.statements.length + present.lostIds.length === 0) return;
    await this.store.contentWrites.write({
      ...this.createWrite(
        pageId,
        ChangeTargetKind.page,
        pageId,
        toLostRecordTexts(present.lostIds),
      ),
      plan: async (context) => {
        const { statements } = await componentRecords.plan(context, published);
        return { statements, replacedTexts: [] };
      },
    });
  }

  private async readDeletedIds(pageId: string): Promise<ReadonlySet<string>> {
    const rows = await this.store.reader.readAll<Pick<ISiteEvent, 'id'>>({
      sql: "SELECT targetId AS id FROM change WHERE pageId = ?1 AND targetKind = ?2 AND action = 'delete'",
      values: [pageId, ChangeTargetKind.incident],
    });
    return new Set(rows.map(({ id }) => id));
  }

  /** Takes one of them back. */
  private async takeBackEvent(
    pageId: string,
    event: ISiteEvent,
    isPageRight: boolean,
  ): Promise<void> {
    const known = await readEvent(this.store.reader, pageId, event);
    if (mergePublicEvent(event, known, isPageRight) === null) return;
    await this.store.contentWrites.write({
      ...this.createWrite(
        pageId,
        ChangeTargetKind.incident,
        event.id,
        toSilencedTexts(event, known),
      ),
      plan: async (context) => {
        const present = await readEvent(context.reader, pageId, event);
        const merged = mergePublicEvent(event, present, isPageRight);
        const statements =
          merged === null
            ? []
            : [
                ...(await this.planRecord(context, pageId, merged, { event, present })),
                ...toPublicStatements({ event, present }),
              ];
        return { statements, replacedTexts: [] };
      },
    });
  }

  /** Plans the write of an event by the rules of its kind. */
  private planRecord(
    context: IContentWriteContext,
    pageId: string,
    record: EventRecord,
    { event, present }: IKnownEvent,
  ): Promise<IStatusStatement[]> {
    const { records } = this.services;
    if (isDowntimeRecord(record)) {
      const presentDowntime = present !== null && isDowntimeRecord(present) ? present : null;
      return records.planDowntime(context, pageId, record, presentDowntime);
    }
    // The page does not tell whether somebody set the impact, but it is so when the components say another one.
    const isAsWorkedOut = records.resolveIncident(record).impact === event.impact;
    const incident = { ...record, impactOverride: isAsWorkedOut ? null : event.impact };
    return records.planIncident(context, pageId, incident, present);
  }

  private createWrite(
    pageId: string,
    kind: ChangeTargetKind,
    id: string,
    writtenTexts: readonly IChangeText[] = [],
  ): Omit<IContentWrite, 'plan'> {
    const { change, seenRevision } = this.createRequest(pageId);
    const { takeBack: action } = restoreActions;
    return { seenRevision, change: { ...change, action, target: { kind, id }, writtenTexts } };
  }

  private createRequest(pageId: string): IContentRequest {
    const actor = { kind: ChangeActorKind.host, id: null };
    return { change: { id: createStatusId(this.random), pageId, actor }, seenRevision: null };
  }
}

/** @returns that the messages of a downtime are switched off, for the log and for Home; nothing when they stay as they were. */
function toSilencedTexts({ kind }: ISiteEvent, present: EventRecord | null): IChangeText[] {
  const isSilenced = present === null && kind === EventKind.maintenance;
  return isSilenced ? toDowntimeTexts(silentTelling) : [];
}

/** @returns which components' record is not whole, for the log and for Home. */
function toLostRecordTexts(componentIds: readonly string[]): IChangeText[] {
  return componentIds.map((text) => ({ name: lostRecordField, text }));
}

/** Reads an event of the database by its kind. */
function readEvent(
  reader: IStatusReader,
  pageId: string,
  { id, kind }: ISiteEvent,
): Promise<EventRecord | null> {
  return kind === EventKind.maintenance
    ? readDowntime(reader, pageId, id)
    : readIncident(reader, pageId, id);
}

/** @returns the statements for what the rules of an event do not write: its postmortem, its time, and that people were told. */
function toPublicStatements({ event, present }: IKnownEvent): IStatusStatement[] {
  const knownIds = new Set(present?.updates.map(({ id }) => id));
  const newIds = event.updates.map(({ id }) => id).filter((id) => !knownIds.has(id));
  const { postmortem } = event;
  return [
    {
      // Without this, the page would say that it was changed just now.
      sql: 'UPDATE incident SET updatedAt = ?2 WHERE id = ?1',
      values: [event.id, event.updatedAtMs],
    },
    // The page has none of an incident that is open again; the text of the backup waits for its next end.
    ...(event.state === PublicEventState.resolved
      ? [
          {
            sql: 'UPDATE incident SET postmortemText = ?2, postmortemPublishedAt = ?3 WHERE id = ?1',
            values: [event.id, postmortem?.text ?? null, postmortem?.publishedAtMs ?? null],
          },
        ]
      : []),
    {
      // The lost server has told whoever was to be told.
      sql: 'UPDATE incidentUpdate SET isTold = 1 WHERE incidentId = ?1 AND id IN (SELECT value FROM json_each(?2))',
      values: [event.id, JSON.stringify(newIds)],
    },
  ];
}
