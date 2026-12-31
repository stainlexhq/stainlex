import { importActions } from '../constants/import-actions.constant.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IImportCandidate, IKeptRow } from '../interfaces/i-import-merge.js';
import type { IImportedDowntime, IImportedIncident } from '../interfaces/i-imported-event.js';
import type { IImportedEventRecord } from '../interfaces/i-imported-event-record.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import {
  readPresentEvents,
  readPresentPostmortems,
  toEventText,
} from './event-import-content.function.js';
import { toClaimStatements, toEventStatements } from './event-import-statements.function.js';
import type { ImportMergeService } from './import-merge.service.js';
import { toDowntimeRecord, toIncidentRecord } from './imported-event.function.js';
import type { IncidentImpactService } from './incident-impact.service.js';

/** The id of a component. */
interface IComponentIdRow {
  id: string;
}

/** How many claims there are for a component. */
interface IClaimCountRow {
  componentId: string;
  count: number;
}

/** How many claims one write goes through at the most, unless a single component has more. */
const claimsOfPortion = 1_000;

/** The services that keep what the components showed. */
interface IComponentServices {
  /** Keeps the record of what each component shows. */
  statuses: ComponentStatusService;
  /** Works that record out again. */
  history: ComponentHistoryService;
}

/**
 * Writes the incidents and the planned downtime of another status page under the ids and the times they had there (F50, design part
 * 3 §13).
 *
 * @remarks
 * Each call is one batch and one row of the change log, however many it brings. It adds what is missing, refreshes what nobody has
 * changed here, and touches nothing else ({@link ImportMergeService}). A downtime that began or ended here at its time counts as
 * changed: written over, its steps would run twice.
 *
 * **Nobody is told of any, neither now nor later.** No notice is made, each update counts as told, and downtime that is still to
 * come has every message switched off. What a person writes here afterwards is told as usual.
 *
 * The components show what the open incidents claim at once. What they showed in the past is in their record after
 * {@link EventImportService.rebuildSpans}, which comes last. All of it is worked out from
 * the updates by the rules of `IncidentService`, so a later change here finds nothing that contradicts itself.
 */
export class EventImportService {
  /**
   * @param store - reads the claims, and writes what follows from them.
   * @param merges - lets the import run again.
   * @param components - keep what the components showed.
   * @param impacts - works out how bad an incident is.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'contentWrites' | 'reader'>,
    private readonly merges: ImportMergeService,
    private readonly components: IComponentServices,
    private readonly impacts: IncidentImpactService,
  ) {}

  /**
   * Writes incidents, after the components.
   *
   * @param request - for whom.
   * @param incidents - the incidents.
   * @returns what somebody changed here, so that it stays.
   */
  writeIncidents(
    request: IContentRequest,
    incidents: readonly IImportedIncident[],
  ): Promise<readonly IKeptRow[]> {
    return this.write(request, importActions.incidents, (pageComponentIds) =>
      incidents.map((incident) => toIncidentRecord(incident, pageComponentIds, this.impacts)),
    );
  }

  /**
   * Writes planned downtime, after the components. What is still to come starts and ends here at its time.
   *
   * @param request - for whom.
   * @param downtimes - the downtime.
   * @returns what somebody changed here, so that it stays.
   */
  writeDowntimes(
    request: IContentRequest,
    downtimes: readonly IImportedDowntime[],
  ): Promise<readonly IKeptRow[]> {
    return this.write(request, importActions.downtimes, (pageComponentIds) =>
      downtimes.map((downtime) => toDowntimeRecord(downtime, pageComponentIds)),
    );
  }

  /**
   * Lists the components whose record {@link rebuildSpans} has to work out again, once every incident and downtime is written.
   *
   * @remarks
   * To work out the record of a component takes its whole history, so to do it with every batch would take the square of that.
   *
   * @returns the ids of the components of which something was written since their record was worked out last, also by an import that
   *   was stopped, in portions that are each done in a moment.
   */
  async listSpanPortions(): Promise<string[][]> {
    const rows = await this.store.reader.readAll<IClaimCountRow>({
      sql: `SELECT componentId, COUNT(*) AS count FROM componentClaim
  WHERE componentId IN (SELECT externalId FROM importedRow WHERE kind = '${ImportedRowKind.staleRecord}')
  GROUP BY componentId ORDER BY componentId`,
      values: [],
    });
    const portions: string[][] = [];
    let claimCount = Infinity;
    for (const { componentId, count } of rows) {
      claimCount += count;
      if (claimCount > claimsOfPortion) {
        portions.push([]);
        claimCount = count;
      }
      portions.at(-1)?.push(componentId);
    }
    return portions;
  }

  /**
   * Works out from all claims what some components showed since the beginning. It gives the same however often it runs, so an import
   * that was stopped before is made good by the next one.
   *
   * @param request - for whom.
   * @param componentIds - the components.
   * @returns the change as logged.
   */
  rebuildSpans(request: IContentRequest, componentIds: readonly string[]): Promise<IChangeRecord> {
    const { change, seenRevision } = request;
    const starts = componentIds.map((componentId) => ({ componentId, startMs: 0 }));
    return this.store.contentWrites.write({
      seenRevision,
      change: {
        ...{ ...change, action: importActions.spans, writtenTexts: [] },
        target: { kind: ChangeTargetKind.page, id: change.pageId },
      },
      plan: async ({ reader }) => ({
        statements: [
          ...(await this.components.history.planSpans(reader, starts)),
          {
            sql: `DELETE FROM importedRow WHERE kind = '${ImportedRowKind.staleRecord}'
  AND externalId IN (SELECT value FROM json_each(?1))`,
            values: [JSON.stringify(componentIds)],
          },
        ],
        replacedTexts: [],
      }),
    });
  }

  /** Writes one batch, logged as a change of the page. */
  private write(
    request: IContentRequest,
    action: string,
    toRecords: (pageComponentIds: ReadonlySet<string>) => IImportedEventRecord[],
  ): Promise<readonly IKeptRow[]> {
    const { pageId } = request.change;
    const kind = ImportedRowKind.incident;
    return this.merges.write(request, action, async (context) => {
      const { atMs, reader } = context;
      const components = await reader.readAll<IComponentIdRow>({
        sql: 'SELECT id FROM component WHERE pageId = ?1',
        values: [pageId],
      });
      const records = toRecords(new Set(components.map(({ id }) => id)));
      const presents = await readPresentEvents(
        reader,
        records.map(({ event }) => event.id),
      );
      const filledRecords = await withPresentPostmortems(reader, records);
      const candidates = records.map((record, place) =>
        toCandidate(record, filledRecords[place] ?? record, presents.get(record.event.id) ?? null),
      );
      const { dueIds, keptIds, notes } = await this.merges.sort(context, kind, candidates);
      const dueRecords = filledRecords.filter(({ event }) => dueIds.has(event.id));
      const names = dueRecords.map(({ event }) => event.name);
      return {
        statements: dueRecords.length === 0 ? [] : this.planRecords(pageId, dueRecords, atMs),
        ...{ notes, writtenTexts: [{ name: 'events', text: names.join('\n') }] },
        kept: keptIds.map((id) => ({ kind, id })),
      };
    });
  }

  /** @returns the statements that write some incidents or downtimes, and what their components showed. */
  private planRecords(
    pageId: string,
    records: readonly IImportedEventRecord[],
    atMs: number,
  ): IStatusStatement[] {
    const marks = toStaleMarks(
      records.map(({ event }) => event.id),
      atMs,
    );
    return [
      ...toEventStatements(pageId, records),
      // Both the components that these claimed before, and those that they claim now.
      marks,
      ...toClaimStatements(records),
      marks,
      ...this.components.statuses.toSpanStatements(pageId, atMs),
    ];
  }
}

/** @returns the incidents, each of whose postmortem nobody could tell whether readers see it with the one that is here, if any. */
async function withPresentPostmortems(
  reader: IStatusReader,
  records: readonly IImportedEventRecord[],
): Promise<readonly IImportedEventRecord[]> {
  const ids = records
    .filter((one) => one.isPostmortemUnproven === true)
    .map(({ event }) => event.id);
  const postmortems = await readPresentPostmortems(reader, ids);
  return records.map((record) => ({
    ...record,
    postmortem: postmortems.get(record.event.id) ?? record.postmortem,
  }));
}

/**
 * @returns what the rule compares. An incident with an unproven postmortem that somebody has changed here is never the same as what
 *   comes: else it would count as written by this import, and the next one that finds the proof would write over it.
 */
function toCandidate(
  record: IImportedEventRecord,
  filled: IImportedEventRecord,
  present: string | null,
): IImportCandidate {
  const { event, isPostmortemUnproven = false } = record;
  const [id, incoming] = [event.id, toEventText(record)];
  if (!isPostmortemUnproven || present === null) return { id, incoming, present };
  return { id, present, incoming: `${incoming} unproven`, filled: toEventText(filled) };
}

/** @returns the statement that notes the components of which some incidents or downtimes claim something: their record is to be rebuilt. */
function toStaleMarks(eventIds: readonly string[], atMs: number): IStatusStatement {
  return {
    sql: `INSERT INTO importedRow (kind, externalId, writtenHash, at)
  SELECT DISTINCT '${ImportedRowKind.staleRecord}', componentId, '', ?2 FROM componentClaim
  WHERE claimedBy IN (SELECT value FROM json_each(?1)) ON CONFLICT DO NOTHING`,
    values: [JSON.stringify(eventIds), atMs],
  };
}
