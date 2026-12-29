import type { IRandom } from '@stainlex/writer-kit';

import { restoreActions } from '../constants/restore-actions.constant.js';
import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWrite } from '../interfaces/i-content-write.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { PageFields } from '../interfaces/i-page-fields.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ComponentStatusService } from './component-status.service.js';
import type { IncidentRecordService } from './incident-record.service.js';
import type { PageSettingsService } from './page-settings.service.js';
import { readDowntime } from './read-downtime.function.js';
import { readIncident } from './read-incident.function.js';
import { type EventRecord, isDowntimeRecord } from './site-event-record.function.js';
import { createStatusId } from './status-id.function.js';
import { planComponents } from './take-back-component.function.js';
import { mergePublicEvent } from './take-back-event.function.js';

/** What turns the parts of a model into statements. */
interface ITakeBackServices {
  records: IncidentRecordService;
  statuses: ComponentStatusService;
  pageSettings: Pick<PageSettingsService, 'read' | 'change'>;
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
   */
  async takeBackComponents(pageId: string, model: ISiteModel): Promise<void> {
    const { reader } = this.store;
    if ((await planComponents({ reader, atMs: 0 }, pageId, model)).length === 0) return;
    await this.store.contentWrites.write({
      ...this.createWrite(pageId, ChangeTargetKind.page, pageId),
      plan: async (context) => ({
        statements: [
          ...(await planComponents(context, pageId, model)),
          ...this.services.statuses.toSpanStatements(pageId, context.atMs),
        ],
        replacedTexts: [],
      }),
    });
  }

  /**
   * Takes one incident or downtime back, with the updates the database lacks.
   *
   * @param pageId - the page.
   * @param event - the public event. Its components must be in the database.
   */
  async takeBackEvent(pageId: string, event: ISiteEvent): Promise<void> {
    const known = await readEvent(this.store.reader, pageId, event);
    if (mergePublicEvent(event, known) === null) return;
    await this.store.contentWrites.write({
      ...this.createWrite(pageId, ChangeTargetKind.incident, event.id),
      plan: async (context) => {
        const present = await readEvent(context.reader, pageId, event);
        const merged = mergePublicEvent(event, present);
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
  ): Omit<IContentWrite, 'plan'> {
    const { change, seenRevision } = this.createRequest(pageId);
    const { takeBack: action } = restoreActions;
    return { seenRevision, change: { ...change, action, target: { kind, id }, writtenTexts: [] } };
  }

  private createRequest(pageId: string): IContentRequest {
    const actor = { kind: ChangeActorKind.host, id: null };
    return { change: { id: createStatusId(this.random), pageId, actor }, seenRevision: null };
  }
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
      sql: 'UPDATE incident SET updatedAt = ?2, postmortemText = ?3, postmortemPublishedAt = ?4 WHERE id = ?1',
      values: [
        ...[event.id, event.updatedAtMs],
        ...[postmortem?.text ?? null, postmortem?.publishedAtMs ?? null],
      ],
    },
    {
      // The lost server has told whoever was to be told.
      sql: 'UPDATE incidentUpdate SET isTold = 1 WHERE incidentId = ?1 AND id IN (SELECT value FROM json_each(?2))',
      values: [event.id, JSON.stringify(newIds)],
    },
  ];
}
