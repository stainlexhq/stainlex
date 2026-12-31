import { importActions } from '../constants/import-actions.constant.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { IncidentOrigin } from '../enums/incident-origin.enum.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IImportedDowntime, IImportedIncident } from '../interfaces/i-imported-event.js';
import type { IImportedEventRecord } from '../interfaces/i-imported-event-record.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import { toClaimStatements, toEventStatements } from './event-import-statements.function.js';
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
 * Each call is one batch and one row of the change log, however many it brings. One that is there already is written over, so that a
 * batch can come twice. What an import may write over is for its caller to know.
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
   * @param store - writes the page.
   * @param components - keep what the components showed.
   * @param impacts - works out how bad an incident is.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'contentWrites' | 'reader'>,
    private readonly components: IComponentServices,
    private readonly impacts: IncidentImpactService,
  ) {}

  /**
   * Writes incidents, after the components.
   *
   * @param request - for whom.
   * @param incidents - the incidents.
   * @returns the change as logged.
   */
  writeIncidents(
    request: IContentRequest,
    incidents: readonly IImportedIncident[],
  ): Promise<IChangeRecord> {
    const names = incidents.map(({ name }) => name);
    return this.write(request, importActions.incidents, names, (pageComponentIds) =>
      incidents.map((incident) => toIncidentRecord(incident, pageComponentIds, this.impacts)),
    );
  }

  /**
   * Writes planned downtime, after the components. What is still to come starts and ends here at its time.
   *
   * @param request - for whom.
   * @param downtimes - the downtime.
   * @returns the change as logged.
   */
  writeDowntimes(
    request: IContentRequest,
    downtimes: readonly IImportedDowntime[],
  ): Promise<IChangeRecord> {
    const names = downtimes.map(({ name }) => name);
    return this.write(request, importActions.downtimes, names, (pageComponentIds) =>
      downtimes.map((downtime) => toDowntimeRecord(downtime, pageComponentIds)),
    );
  }

  /**
   * Lists the components whose record {@link rebuildSpans} has to work out again, once every incident and downtime is written.
   *
   * @remarks
   * To work out the record of a component takes its whole history, so to do it with every batch would take the square of that.
   *
   * @param pageId - the page.
   * @returns the ids of the components of which something that came over speaks, in portions that are each done in a moment.
   */
  async listSpanPortions(pageId: string): Promise<string[][]> {
    const rows = await this.store.reader.readAll<IClaimCountRow>({
      sql: `SELECT componentId, COUNT(*) AS count FROM componentClaim
  WHERE componentId IN (SELECT componentId FROM incidentComponent JOIN incident ON incident.id = incidentId
    WHERE pageId = ?1 AND origin = '${IncidentOrigin.import}')
  GROUP BY componentId ORDER BY componentId`,
      values: [pageId],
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
        statements: await this.components.history.planSpans(reader, starts),
        replacedTexts: [],
      }),
    });
  }

  /** Writes one batch, logged as a change of the page. */
  private write(
    { change, seenRevision }: IContentRequest,
    action: string,
    names: readonly string[],
    toRecords: (pageComponentIds: ReadonlySet<string>) => IImportedEventRecord[],
  ): Promise<IChangeRecord> {
    const { pageId } = change;
    const { statuses } = this.components;
    return this.store.contentWrites.write({
      seenRevision,
      change: {
        ...{ ...change, action, target: { kind: ChangeTargetKind.page, id: pageId } },
        writtenTexts: [{ name: 'events', text: names.join('\n') }],
      },
      plan: async ({ atMs, reader }) => {
        const components = await reader.readAll<IComponentIdRow>({
          sql: 'SELECT id FROM component WHERE pageId = ?1',
          values: [pageId],
        });
        const records = toRecords(new Set(components.map(({ id }) => id)));
        return {
          statements: [
            ...toEventStatements(pageId, records),
            ...toClaimStatements(records),
            ...statuses.toSpanStatements(pageId, atMs),
          ],
          replacedTexts: [],
        };
      },
    });
  }
}
