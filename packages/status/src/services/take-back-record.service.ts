import { claimedByHand } from '../constants/component-statuses.constant.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type { IRecordStart } from '../interfaces/i-record-start.js';
import type { IPublishedPage } from '../interfaces/i-restored-page.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteImportedDay } from '../interfaces/i-site-imported-day.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteUptime } from '../interfaces/i-site-uptime.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { ComponentHistoryService } from './component-history.service.js';
import type { ComponentStatusService } from './component-status.service.js';
import type { EmergencyStandingService } from './emergency-standing.service.js';
import { toClaim } from './emergency-spans.function.js';
import { type IHandClaim, resolveHandRecord } from './hand-record.function.js';

const dayMs = 86_400_000;

/** A claim of the database, with who made it. */
interface IClaimRow extends IHandClaim, Pick<IComponentClaim, 'componentId'> {
  claimedBy: string;
}

/** A component whose uptime the page shows. */
interface IToldComponent extends ISiteComponent {
  uptime: ISiteUptime;
}

/** A component whose claims by hand are replaced. */
interface IRecordChange extends IRecordStart {
  /** All its claims by hand, the oldest first. */
  claims: readonly IHandClaim[];
}

/** The downtime of one day that came from another status page. */
interface IDayRow extends Omit<ISiteImportedDay, 'dayCount'> {
  componentId: string;
}

/** When the change that `publish.json` names was made here. */
interface IEditionRow {
  at: number;
}

/** What brings the record of the components up to the page. */
interface IRecordPlan {
  /** The statements; none when nothing is lacking. */
  statements: readonly IStatusStatement[];
  /** The components of which an outage still counts otherwise than readers saw it. */
  lostIds: readonly string[];
}

/**
 * Plans what brings the record of what components showed up to the public page after a restore (F50, design part 3 §16.2), so that
 * the uptime is what readers saw.
 *
 * @remarks
 * What comes back are **claims by hand**, and never spans: a span would be gone the next time that the record is worked out from the
 * claims. The days that an import has counted come back as they are.
 */
export class TakeBackRecordService {
  /**
   * @param standings - works out what a public event claimed.
   * @param history - works the spans out from the claims.
   * @param statuses - ends every write with what the components show now.
   */
  constructor(
    private readonly standings: Pick<EmergencyStandingService, 'resolveClaims'>,
    private readonly history: ComponentHistoryService,
    private readonly statuses: ComponentStatusService,
  ) {}

  /**
   * @param context - the write's reader and time.
   * @param published - what is public. Its components and its events must be in the database.
   * @returns the statements, and what they cannot bring back.
   */
  async plan(
    { atMs, reader }: IContentWriteContext,
    { editionRevision, manifest, model }: IPublishedPage,
  ): Promise<IRecordPlan> {
    const components = model.components.filter(isTold);
    const isPageRight = editionRevision === null;
    const newsAfterMs = isPageRight
      ? Infinity
      : await readEditionTime(reader, model.page.id, manifest.adminChangeMark);
    const rows = await readClaims(reader, components);
    const publicClaims = Map.groupBy(
      model.events.flatMap((event) => this.standings.resolveClaims(event)),
      ({ componentId }) => componentId,
    );
    const records = components.map(({ createdAtMs, id, uptime }) => {
      const own = Map.groupBy(rows.get(id) ?? [], ({ claimedBy }) => claimedBy === claimedByHand);
      const record = resolveHandRecord({
        ...{ createdAtMs, newsAfterMs, shown: uptime.spans.map(toClaim) },
        ...{ byHand: own.get(true) ?? [], ownEvents: own.get(false) ?? [] },
        publicEvents: publicClaims.get(id) ?? [],
      });
      return { ...record, componentId: id };
    });
    const changes = records.flatMap(({ changedFromMs, claims, componentId }) =>
      changedFromMs === null ? [] : [{ claims, componentId, startMs: changedFromMs }],
    );
    const claimStatements =
      changes.length === 0
        ? []
        : [
            ...toClaimStatements(changes),
            ...(await this.history.planSpans(
              reader,
              changes.map(({ componentId, startMs }) => ({ componentId, startMs })),
            )),
            ...this.statuses.toSpanStatements(model.page.id, atMs),
          ];
    return {
      statements: [
        ...claimStatements,
        // Only an import writes days, so a database that knows the page has them all.
        ...(isPageRight ? await planDays(reader, model, components) : []),
      ],
      lostIds: records
        .filter(({ isIncomplete }) => isIncomplete)
        .map(({ componentId }) => componentId),
    };
  }
}

/** @returns whether the page tells what a component showed. */
function isTold(component: ISiteComponent): component is IToldComponent {
  return component.uptime !== null;
}

/** @returns when the change was made that the page was published with. */
async function readEditionTime(
  reader: IStatusReader,
  pageId: string,
  mark: string | null,
): Promise<number> {
  const [edition] = await reader.readAll<IEditionRow>({
    sql: 'SELECT at FROM change WHERE mark = ?1 AND pageId = ?2',
    values: [mark, pageId],
  });
  return edition?.at ?? 0;
}

/** Reads all that was ever claimed for components, by their ids, the oldest first. */
async function readClaims(
  reader: IStatusReader,
  components: readonly IToldComponent[],
): Promise<ReadonlyMap<string, readonly IClaimRow[]>> {
  const rows = await reader.readAll<IClaimRow>({
    sql: `SELECT componentId, claimedBy, status, startedAt, endedAt, isImported FROM componentClaim
  WHERE componentId IN (SELECT value FROM json_each(?1)) ORDER BY componentId, startedAt, rowid`,
    values: [JSON.stringify(components.map(({ id }) => id))],
  });
  return Map.groupBy(rows, ({ componentId }) => componentId);
}

/** @returns the statements that replace what was set by hand. */
function toClaimStatements(changes: readonly IRecordChange[]): IStatusStatement[] {
  const claims = changes.flatMap((change) =>
    change.claims.map((claim) => ({ ...claim, componentId: change.componentId })),
  );
  return [
    {
      sql: `DELETE FROM componentClaim WHERE claimedBy = '${claimedByHand}' AND componentId IN (SELECT value FROM json_each(?1))`,
      values: [JSON.stringify(changes.map(({ componentId }) => componentId))],
    },
    {
      sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt, endedAt, isImported)
  SELECT value ->> 'componentId', '${claimedByHand}', value ->> 'status', value ->> 'startedAt', value ->> 'endedAt',
    value ->> 'isImported' FROM json_each(?1) ORDER BY key`,
      values: [JSON.stringify(claims)],
    },
  ];
}

/** Plans the imported days, which are those of the page for as long as it reaches back. */
async function planDays(
  reader: IStatusReader,
  { days: { firstDay, lastDay } }: ISiteModel,
  components: readonly IToldComponent[],
): Promise<IStatusStatement[]> {
  const componentIdsJson = JSON.stringify(components.map(({ id }) => id));
  const presents = await reader.readAll<IDayRow>({
    sql: `SELECT componentId, day, majorSeconds, partialSeconds FROM componentDay
  WHERE componentId IN (SELECT value FROM json_each(?1)) AND day BETWEEN ?2 AND ?3`,
    values: [componentIdsJson, firstDay, lastDay],
  });
  const wanted = components.flatMap(({ id, uptime }) =>
    uptime.importedDays.flatMap((run) => listDays(id, run)),
  );
  const [presentKeys, wantedKeys] = [presents, wanted].map(
    (rows) => new Set(rows.map(describeDay)),
  );
  const gone = presents.filter((row) => wantedKeys?.has(describeDay(row)) === false);
  const lacking = wanted.filter((row) => presentKeys?.has(describeDay(row)) === false);
  if (gone.length + lacking.length === 0) return [];
  return [
    {
      sql: `DELETE FROM componentDay WHERE (componentId, day) IN (
  SELECT value ->> 'componentId', value ->> 'day' FROM json_each(?1))`,
      values: [JSON.stringify(gone)],
    },
    {
      sql: `INSERT INTO componentDay (componentId, day, majorSeconds, partialSeconds)
  SELECT value ->> 'componentId', value ->> 'day', value ->> 'majorSeconds', value ->> 'partialSeconds' FROM json_each(?1)`,
      values: [JSON.stringify(lacking)],
    },
  ];
}

/** @returns each day of an entry by itself. */
function listDays(
  componentId: string,
  { day, dayCount = 1, majorSeconds, partialSeconds }: ISiteImportedDay,
): IDayRow[] {
  return Array.from({ length: dayCount }, (_, place) => ({
    ...{ componentId, majorSeconds, partialSeconds },
    day: new Date(Date.parse(day) + place * dayMs).toISOString().slice(0, 10),
  }));
}

/** @returns a day with all that is stored of it, to compare it. */
function describeDay({ componentId, day, majorSeconds, partialSeconds }: IDayRow): string {
  return [componentId, day, majorSeconds, partialSeconds].join(' ');
}
